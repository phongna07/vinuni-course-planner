"use client";

import { useRef, useState, type ChangeEvent } from "react";
import {
  AlertCircle,
  ArrowDownUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Upload,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  downloadTextFile,
  formatCourseList,
  MAX_COURSE_LIST_FILE_BYTES,
  parseCourseList,
  validateCourseListFile,
  validateCourseListText,
  type CourseListFileErrorReason,
  type CourseListLineError,
} from "@/lib/course-list";
import { Course, SelectedCourse } from "@/types/course";

type ImportResult =
  | { status: "fileError"; fileName: string; reason: CourseListFileErrorReason }
  | {
      status: "parsed";
      fileName: string;
      addedCount: number;
      errors: CourseListLineError[];
    };

type DialogTab = "export" | "import";

interface ImportExportButtonProps {
  /** Course catalog used to validate imported lines. */
  catalog: Course[];
  /** Currently selected courses (exported and used to detect duplicates). */
  courses: SelectedCourse[];
  /** Adds the valid imported courses to the current selection. */
  onImport: (courses: Course[]) => void;
  disabled?: boolean;
}

export function ImportExportButton({
  catalog,
  courses,
  onImport,
  disabled = false,
}: ImportExportButtonProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<DialogTab>("export");
  const [copied, setCopied] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const t = useTranslations("ImportExport");
  const tCommon = useTranslations("Common");

  const noCourses = courses.length === 0;
  const courseListText = formatCourseList(courses);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setTab(noCourses ? "import" : "export");
      setImportResult(null);
      setCopied(false);
    }
    setOpen(nextOpen);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(courseListText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy text:", err);
      toast.error(t("copyFailed"));
    }
  };

  const handleDownload = () => {
    downloadTextFile(`${courseListText}\n`);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Reset so choosing the same file again still triggers a change event.
    input.value = "";
    if (!file) return;

    const fileError = validateCourseListFile(file);
    if (fileError) {
      setImportResult({ status: "fileError", fileName: file.name, reason: fileError });
      return;
    }

    setImporting(true);
    try {
      const text = await file.text();
      const textError = validateCourseListText(text);
      if (textError) {
        setImportResult({
          status: "fileError",
          fileName: file.name,
          reason: textError,
        });
        return;
      }

      const result = parseCourseList(text, catalog, courses);
      if (result.courses.length > 0) {
        onImport(result.courses);
      }

      setImportResult({
        status: "parsed",
        fileName: file.name,
        addedCount: result.courses.length,
        errors: result.errors,
      });

      if (result.courses.length > 0) {
        toast.success(t("toastImported", { count: result.courses.length }), {
          description:
            result.errors.length > 0
              ? t("toastSkipped", { count: result.errors.length })
              : undefined,
        });
      } else {
        toast.error(t("toastNothingImported"));
      }
    } catch (err) {
      console.error("Failed to read course list file:", err);
      setImportResult({
        status: "fileError",
        fileName: file.name,
        reason: "notText",
      });
    } finally {
      setImporting(false);
    }
  };

  const describeLineError = (error: CourseListLineError) => {
    const values = {
      course: error.course ?? "",
      section: error.section ?? "",
      actualCourse: error.actualCourse ?? "",
    };
    return t(`lineErrors.${error.reason}`, values);
  };

  const describeFileError = (reason: CourseListFileErrorReason) =>
    t(`fileErrors.${reason}`, {
      maxKb: Math.round(MAX_COURSE_LIST_FILE_BYTES / 1024),
    });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={disabled}
                  aria-label={t("button")}
                >
                  <ArrowDownUp className="h-4 w-4" />
                  <span className="hidden sm:inline">{t("button")}</span>
                </Button>
              </DialogTrigger>
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <p>{t("tooltip")}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <DialogContent
        className="sm:max-w-[560px]"
        closeLabel={tCommon("close")}
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as DialogTab)}
          className="min-w-0 gap-4"
        >
          <TabsList className="w-full">
            <TabsTrigger value="export">
              <Download aria-hidden="true" />
              {t("exportTab")}
            </TabsTrigger>
            <TabsTrigger value="import">
              <Upload aria-hidden="true" />
              {t("importTab")}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="export" className="flex min-w-0 flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {t("exportDescription")}
            </p>
            <Textarea
              value={courseListText}
              readOnly
              aria-label={t("exportTab")}
              className="min-h-[200px] resize-none font-mono text-sm"
              placeholder={t("empty")}
            />
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                onClick={handleCopy}
                className="gap-2"
                disabled={noCourses}
              >
                {copied ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copied ? t("copied") : t("copy")}
              </Button>
              <Button
                variant="outline"
                onClick={handleDownload}
                className="gap-2"
                disabled={noCourses}
              >
                <Download className="h-4 w-4" />
                {t("download")}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="import" className="flex min-w-0 flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {t("importDescription")}
            </p>
            <div className="rounded-md border bg-muted/50 p-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {t("formatLabel")}
              </p>
              <code className="block break-words font-mono text-xs">
                {t("formatExample")}
              </code>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,text/plain"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={handleFileChange}
            />
            <Button
              variant="outline"
              className="gap-2 self-start"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
            >
              <Upload className="h-4 w-4" />
              {importing ? tCommon("loading") : t("chooseFile")}
            </Button>

            {importResult && (
              <ImportResultView
                result={importResult}
                describeFileError={describeFileError}
                describeLineError={describeLineError}
              />
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="default">{tCommon("close")}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ImportResultViewProps {
  result: ImportResult;
  describeFileError: (reason: CourseListFileErrorReason) => string;
  describeLineError: (error: CourseListLineError) => string;
}

function ImportResultView({
  result,
  describeFileError,
  describeLineError,
}: ImportResultViewProps) {
  const t = useTranslations("ImportExport");

  if (result.status === "fileError") {
    return (
      <Alert variant="destructive" role="alert">
        <AlertCircle />
        <AlertTitle>{t("fileErrorTitle")}</AlertTitle>
        <AlertDescription>
          <p className="break-all font-mono text-xs">{result.fileName}</p>
          <p>{describeFileError(result.reason)}</p>
        </AlertDescription>
      </Alert>
    );
  }

  const { addedCount, errors } = result;

  return (
    <div className="flex min-w-0 flex-col gap-3" aria-live="polite">
      {addedCount > 0 ? (
        <Alert>
          <CheckCircle2 className="text-green-600 dark:text-green-400" />
          <AlertTitle>{t("importedTitle", { count: addedCount })}</AlertTitle>
          <AlertDescription>
            <p className="break-all font-mono text-xs">{result.fileName}</p>
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>{t("nothingImportedTitle")}</AlertTitle>
          <AlertDescription>
            <p className="break-all font-mono text-xs">{result.fileName}</p>
          </AlertDescription>
        </Alert>
      )}

      {errors.length > 0 && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>{t("skippedTitle", { count: errors.length })}</AlertTitle>
          <AlertDescription className="w-full min-w-0">
            <ul className="mt-1 flex max-h-48 w-full flex-col gap-2 overflow-y-auto pr-1">
              {errors.map((error) => (
                <li key={error.line} className="min-w-0">
                  <p className="font-medium">
                    {t("lineError", {
                      line: error.line,
                      message: describeLineError(error),
                    })}
                  </p>
                  <p className="truncate font-mono text-xs opacity-80">
                    {error.content}
                  </p>
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
