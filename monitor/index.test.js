/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
    fetchAllCoursePages,
    fetchAndWriteCourseData,
    fetchCoursePage,
    getHeadlessOption,
    mergeCoursePages,
    sanitizeCoursePages,
    serializeRawData,
    sortObjectKeys,
    validateCoursePage,
    writeRawDataAtomically,
} = require('./index');

function createPage(page, total, resultCount, overrides = {}) {
    return {
        success: true,
        requestId: `request-${page}`,
        traceId: `trace-${page}`,
        data: {
            page,
            skip: (page - 1) * 100,
            limit: 100,
            total,
            result: Array.from(
                { length: resultCount },
                (_, index) => ({ _id: `${page}-${index}` })
            ),
        },
        ...overrides,
    };
}

const noRetryDelay = { retryDelayMs: 0, wait: async () => {} };

function createTemporaryFile(t, contents = 'existing data') {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'course-monitor-'));
    const filePath = path.join(directory, 'raw-data.js');
    fs.writeFileSync(filePath, contents, 'utf8');
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return filePath;
}

test('importing the monitor exposes helpers without starting automation', () => {
    assert.equal(typeof fetchAndWriteCourseData, 'function');
});

test('fetchCoursePage calls the student gateway route with the portal origin', async () => {
    let request;
    const page = await fetchCoursePage(
        1,
        'Bearer token',
        { 'user-agent': 'browser' },
        undefined,
        async (url, options) => {
            request = { url, options };
            return { ok: true, status: 200, json: async () => createPage(1, 1, 1) };
        }
    );

    assert.equal(page.data.total, 1);
    assert.match(
        request.url.pathname,
        /^\/student\/qldt\/dang-ky-tin-chi\/sinh-vien\/lop-hoc-phan\//
    );
    assert.equal(request.options.headers.origin, 'https://one.vinuni.edu.vn');
    assert.equal(request.options.headers.authorization, 'Bearer token');
    assert.equal(request.options.headers['user-agent'], 'browser');
});

test('getHeadlessOption validates and parses the command-line option', () => {
    assert.equal(getHeadlessOption(['node', 'index.js']), true);
    assert.equal(getHeadlessOption(['node', 'index.js', '--headless=false']), false);
    assert.throws(
        () => getHeadlessOption(['node', 'index.js', '--headless=invalid']),
        /must be either true or false/
    );
});

test('serialization removes volatile request identifiers', () => {
    const page = createPage(1, 1, 1);
    const stablePages = sanitizeCoursePages([page]);
    const output = serializeRawData([page]);
    const json = output.match(/^export const TABLES = ([\s\S]+);\n$/)[1];

    assert.deepEqual(Object.keys(stablePages[0]), ['success', 'data']);
    assert.equal(output.includes('requestId'), false);
    assert.equal(output.includes('traceId'), false);
    assert.deepEqual(JSON.parse(json), stablePages);
});

test('sortObjectKeys sorts nested object keys and preserves array order', () => {
    const sorted = sortObjectKeys({
        b: 1,
        a: [{ z: 1, y: 2 }, { x: [3, 1, 2] }],
        c: { e: null, d: 'value' },
    });

    assert.deepEqual(Object.keys(sorted), ['a', 'b', 'c']);
    assert.deepEqual(Object.keys(sorted.a[0]), ['y', 'z']);
    assert.deepEqual(sorted.a[1].x, [3, 1, 2]);
    assert.deepEqual(Object.keys(sorted.c), ['d', 'e']);
});

test('serialization ignores field order returned by the API', () => {
    const first = createPage(1, 1, 0);
    const second = createPage(1, 1, 0);
    first.data.result = [{ id: '1-0', children: [], nhanSuList: [] }];
    second.data.result = [{ nhanSuList: [], id: '1-0', children: [] }];
    second.data = {
        result: second.data.result,
        total: 1,
        limit: 100,
        skip: 0,
        page: 1,
    };

    assert.equal(serializeRawData([first]), serializeRawData([second]));
});

test('fetchAllCoursePages derives and fetches more than four pages', async () => {
    const requestedPages = [];
    const fetchPage = async (pageNumber) => {
        requestedPages.push(pageNumber);
        return createPage(pageNumber, 450, pageNumber === 5 ? 50 : 100);
    };

    const pages = await fetchAllCoursePages('Bearer token', {}, fetchPage);

    assert.equal(pages.length, 5);
    assert.deepEqual(requestedPages.sort((a, b) => a - b), [1, 2, 3, 4, 5]);
});

test('validation rejects malformed and inconsistent pages', async () => {
    assert.throws(
        () => validateCoursePage(createPage(2, 1, 1), 1),
        /reported page 2/
    );
    assert.throws(
        () => validateCoursePage(createPage(1, 1, 1, { success: false }), 1),
        /was not successful/
    );

    await assert.rejects(
        fetchAllCoursePages('Bearer token', {}, async (pageNumber) =>
            createPage(pageNumber, pageNumber === 1 ? 150 : 151, pageNumber === 1 ? 100 : 50),
        noRetryDelay
        ),
        /inconsistent total/
    );
});

test('fetchAllCoursePages retries when the total changes mid-fetch', async () => {
    let attempt = 0;
    const fetchPage = async (pageNumber) => {
        if (pageNumber === 1) attempt += 1;
        // The first snapshot races a newly opened section; the second is stable.
        const total = attempt === 1 && pageNumber === 2 ? 151 : 150;
        return createPage(pageNumber, total, pageNumber === 1 ? 100 : 50);
    };

    const pages = await fetchAllCoursePages(
        'Bearer token',
        {},
        fetchPage,
        noRetryDelay
    );

    assert.equal(attempt, 2);
    assert.equal(pages.length, 2);
});

test('fetchAllCoursePages does not retry non-consistency errors', async () => {
    let calls = 0;

    await assert.rejects(
        fetchAllCoursePages('Bearer token', {}, async () => {
            calls += 1;
            throw new Error('Course-list page 1 returned HTTP 401');
        }, noRetryDelay),
        /HTTP 401/
    );
    assert.equal(calls, 1);
});

test('writeRawDataAtomically leaves identical content untouched', async (t) => {
    const filePath = createTemporaryFile(t, 'same content');
    const before = fs.statSync(filePath);

    assert.equal(
        await writeRawDataAtomically('same content', filePath),
        false
    );

    const after = fs.statSync(filePath);
    assert.equal(after.ino, before.ino);
    assert.equal(fs.readFileSync(filePath, 'utf8'), 'same content');
});

test('incomplete fetches preserve the existing raw-data file', async (t) => {
    const filePath = createTemporaryFile(t);
    const fetchPage = async (pageNumber) =>
        createPage(pageNumber, 201, pageNumber < 3 ? 100 : 0);

    await assert.rejects(
        fetchAndWriteCourseData('Bearer token', {}, {
            fetchPage,
            outputPath: filePath,
            retry: noRetryDelay,
        }),
        /expected 201 records but found 200/
    );

    assert.equal(fs.readFileSync(filePath, 'utf8'), 'existing data');
});

test('a complete changed fetch replaces the raw-data file', async (t) => {
    const filePath = createTemporaryFile(t);
    const result = await fetchAndWriteCourseData('Bearer token', {}, {
        fetchPage: async () => createPage(1, 1, 1),
        outputPath: filePath,
    });

    assert.deepEqual(result, {
        changed: true,
        pageCount: 1,
        recordCount: 1,
        snapshotCounts: [1, 1],
    });
    assert.match(fs.readFileSync(filePath, 'utf8'), /^export const TABLES = /);
});

function createSnapshot(records, limit = 100) {
    return [{ success: true, data: { page: 1, limit, total: records.length, result: records } }];
}

test('mergeCoursePages keeps one copy of sections present in both lists', () => {
    const round = createSnapshot([
        { _id: 'a', maHocPhan: 'COMP1010', ten: 'COMP1010-01', source: 'round' },
    ]);
    const semester = createSnapshot([
        { _id: 'a', maHocPhan: 'COMP1010', ten: 'COMP1010-01', source: 'semester' },
        { _id: 'b', maHocPhan: 'ACCT2010', ten: 'ACCT2010-01' },
    ]);

    const [page] = mergeCoursePages([round, semester]);

    assert.equal(page.data.total, 2);
    assert.deepEqual(page.data.result.map((record) => record._id), ['b', 'a']);
    assert.equal(page.data.result[1].source, 'round');
});

test('mergeCoursePages re-paginates into consistent pages', () => {
    const records = Array.from({ length: 5 }, (_, index) => ({
        _id: `id-${index}`,
        maHocPhan: `C${index}`,
        ten: `C${index}-01`,
    }));

    const pages = mergeCoursePages([createSnapshot(records.slice(0, 3)), createSnapshot(records)], 2);

    assert.deepEqual(pages.map(({ data }) => [data.page, data.skip, data.total, data.result.length]), [
        [1, 0, 5, 2],
        [2, 2, 5, 2],
        [3, 4, 5, 1],
    ]);
});

test('mergeCoursePages rejects records without an id', () => {
    assert.throws(
        () => mergeCoursePages([createSnapshot([{ maHocPhan: 'X' }])]),
        /missing an _id/
    );
});

test('fetchAndWriteCourseData fetches the round and semester lists', async (t) => {
    const filePath = createTemporaryFile(t);
    const conditions = [];
    const fetchPage = async (pageNumber, authorization, headers, condition) => {
        conditions.push(condition);
        const records = condition.idDot
            ? [{ _id: 'in-round', maHocPhan: 'B' }]
            : [{ _id: 'in-round', maHocPhan: 'B' }, { _id: 'extra', maHocPhan: 'A' }];
        return createSnapshot(records)[0];
    };

    const result = await fetchAndWriteCourseData('Bearer token', {}, {
        fetchPage,
        outputPath: filePath,
    });

    assert.equal(conditions.length, 2);
    assert.equal(typeof conditions[0].idDot, 'string');
    assert.equal('idDot' in conditions[1], false);
    assert.deepEqual(result.snapshotCounts, [1, 2]);
    assert.equal(result.recordCount, 2);
});
