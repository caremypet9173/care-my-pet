"use client";

import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { useLocale } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { trackFlow } from "@/lib/telemetry";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconFlask,
  IconPill,
  IconScale,
  IconSparkles,
  IconStethoscope,
  IconUpload,
  IconX,
} from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import type { Pet } from "@/features/pets/types";
import {
  commitDischargeBatchImport,
  computeFileSha256,
  extractClinicalDischarge,
} from "./discharge-import-service";
import type { DischargeParsedState } from "./discharge-types";
import { FormattedMedicalText } from "./formatted-text";
import {
  getPdfImportHistory,
  getSuggestedNextPages,
  recordPdfImportPages,
  type ImportedPdfHistory,
} from "./pdf-history";
import type { PdfInfo } from "./pdf-page-utils";
import { DischargePdfPageViewer } from "./discharge-pdf-page-viewer";
import "@/styles/discharge-import.css";

import { MAX_DISCHARGE_PAGES } from "../../../supabase/functions/_shared/pdf-limits.mjs";

interface DischargeImportProps {
  pet: Pick<Pet, "id" | "imie"> & { gospodarstwo_id?: string };
  householdId?: string;
  initialFile?: File | null;
  onClose: () => void;
}

type TabKey = "labs" | "events" | "weights" | "meds";
type ImportStep = "upload" | "configure" | "analyzing" | "review" | "success";

function formatPagesSummary(pages: number[], pl: boolean): string {
  if (!pages || pages.length === 0) return pl ? "brak" : "none";
  if (pages.length === 1) return pl ? `strona ${pages[0]}` : `page ${pages[0]}`;
  const ranges: string[] = [];
  let start = pages[0];
  for (let i = 0; i < pages.length; i++) {
    const end = pages[i];
    if (pages[i + 1] === end + 1) continue;
    ranges.push(start === end ? String(start) : `${start}–${end}`);
    start = pages[i + 1];
  }
  return `${pl ? "strony" : "pages"} ${ranges.join(", ")}`;
}

function formatPagesCount(count: number, pl: boolean, accusative = false): string {
  if (!pl) return count === 1 ? "page" : "pages";
  if (count === 1) return accusative ? "stronę" : "strona";
  if (count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14)) return "strony";
  return "stron";
}

export function DischargeImport({
  pet,
  householdId,
  initialFile,
  onClose,
}: DischargeImportProps) {
  const locale: "pl" | "en" = useLocale() === "en" ? "en" : "pl";
  const pl = locale === "pl";
  const [preview, setPreview] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const [step, setStep] = useState<ImportStep>("upload");
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [pdfInfo, setPdfInfo] = useState<PdfInfo | null>(null);
  const [rawSha256, setRawSha256] = useState<string>("");
  const [pdfHistory, setPdfHistory] = useState<ImportedPdfHistory | null>(null);

  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [page, setPage] = useState(1);
  const [activePagesInfo, setActivePagesInfo] = useState<{
    pages: number[];
    total: number;
  } | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [sha256, setSha256] = useState<string>("");
  const [discharge, setDischarge] = useState<DischargeParsedState | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("labs");
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isInspecting, setIsInspecting] = useState(Boolean(initialFile));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<{
    reports_count: number;
    events_count: number;
    weights_count: number;
    vitals_count?: number;
  } | null>(null);

  const [petDetails, setPetDetails] = useState<{ imie: string; gospodarstwo_id?: string }>({
    imie: pet.imie || "",
    gospodarstwo_id: householdId || pet.gospodarstwo_id,
  });

  useEffect(() => {
    if (!petDetails.imie || !petDetails.gospodarstwo_id) {
      let cancelled = false;
      const client = createClient();
      void client
        .from("zwierze")
        .select("imie, gospodarstwo_id")
        .eq("id", pet.id)
        .maybeSingle()
        .then(
          ({ data, error: petErr }) => {
            if (cancelled) return;
            if (!petErr && data) {
              setPetDetails((prev) => ({
                imie: prev.imie || data.imie || "",
                gospodarstwo_id: prev.gospodarstwo_id || data.gospodarstwo_id || undefined,
              }));
            }
          },
          (err: unknown) => {
            if (!cancelled) {
              console.error("Failed to load pet details for discharge import:", err);
            }
          },
        );
      return () => {
        cancelled = true;
      };
    }
  }, [pet.id, petDetails.imie, petDetails.gospodarstwo_id]);

  const [fileToInspect, setFileToInspect] = useState(initialFile);

  useEffect(() => {
    if (!fileToInspect) return;
    let active = true;
    const selectedFile = fileToInspect;
    Promise.all([
      import("./pdf-page-utils").then(({ inspectPdf }) => inspectPdf(selectedFile)),
      computeFileSha256(selectedFile),
    ]).then(([info, computedHash]) => {
      if (!active) return;
      setPreview(false);
      setRawFile(selectedFile);
      setPdfInfo(info);
      setRawSha256(computedHash);

      const history = getPdfImportHistory(pet.id, computedHash);
      setPdfHistory(history);

      const suggested = getSuggestedNextPages(info.pageCount, history, MAX_DISCHARGE_PAGES);
      setSelectedPages(suggested.pages);
      if (suggested.pages.length > 0) {
        setPage(suggested.pages[0]);
      } else {
        setPage(1);
      }

      setStep("configure");
    }).catch((err: unknown) => {
      if (!active) return;
      setError(err instanceof Error ? err.message : (pl ? "Nie udało się odczytać pliku PDF." : "Could not read the PDF."));
      setStep("upload");
    }).finally(() => {
      if (active) setIsInspecting(false);
    });
    return () => { active = false; };
  }, [fileToInspect, pet.id, pl]);

  function handleFileProcess(selectedFile: File) {
    if (isInspecting) return;
    if (selectedFile.type !== "application/pdf") {
      setError(
        pl
          ? "Dozwolone są wyłącznie pliki PDF (np. wypis z kliniki)."
          : "Only PDF files are allowed (e.g. a clinic discharge summary).",
      );
      return;
    }
    if (selectedFile.size > 12 * 1024 * 1024) {
      setError(
        pl
          ? "Plik jest za duży (maksymalny rozmiar to 12 MB)."
          : "The file is too large (maximum size is 12 MB).",
      );
      return;
    }

    setError(null);
    setIsInspecting(true);

    setFileToInspect(selectedFile);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const droppedFile = e.dataTransfer.files?.[0];
    if (droppedFile) {
      void handleFileProcess(droppedFile);
    }
  }

  function handleTogglePage(pageNumber: number) {
    if (!pdfInfo || isAllPagesAlreadyImported) return;
    setError(null);

    setSelectedPages((prev) => {
      if (prev.includes(pageNumber)) {
        return prev.filter((p) => p !== pageNumber);
      }
      if (prev.length >= MAX_DISCHARGE_PAGES) {
        setError(
          pl
            ? `Osiągnięto limit ${MAX_DISCHARGE_PAGES} stron na jedną analizę. Odznacz inną stronę, aby dodać stronę ${pageNumber}.`
            : `Limit of ${MAX_DISCHARGE_PAGES} pages per analysis reached. Unselect another page to add page ${pageNumber}.`,
        );
        return prev;
      }
      return [...prev, pageNumber].sort((a, b) => a - b);
    });
  }

  async function handleStartExtraction() {
    if (!rawFile || !pdfInfo) return;

    if (selectedPages.length === 0) {
      setError(
        pl
          ? "Wybierz przynajmniej jedną stronę do analizy."
          : "Select at least one page to analyze.",
      );
      return;
    }
    if (selectedPages.length > MAX_DISCHARGE_PAGES) {
      setError(
        pl
          ? `Wybrano ${selectedPages.length} stron. Maksymalny dopuszczalny limit to ${MAX_DISCHARGE_PAGES} stron w jednej turze.`
          : `Selected ${selectedPages.length} pages. The maximum limit is ${MAX_DISCHARGE_PAGES} pages per batch.`,
      );
      return;
    }

    setError(null);
    setStep("analyzing");
    trackFlow("discharge_import_start", { pages: selectedPages.length });

    try {
      const { sliceSelectedPdfPages } = await import("./pdf-page-utils");
      const fileToProcess = await sliceSelectedPdfPages(rawFile, selectedPages);
      setFile(fileToProcess);
      setActivePagesInfo({ pages: selectedPages, total: pdfInfo.pageCount });

      const result = await extractClinicalDischarge(pet.id, fileToProcess, locale);
      setDischarge(result.discharge);
      setSha256(result.sha256);
      setStep("review");
    } catch (err) {
      trackFlow("discharge_import_error", { stage: "extract" });
      const msg = err instanceof Error ? err.message : String(err);
      setError(
        msg ||
          (pl
            ? "Nie udało się przeanalizować wybranego fragmentu. Spróbuj ponownie."
            : "Could not analyze the selected pages. Please try again."),
      );
      setStep("configure");
    }
  }

  function handleNextChunkImport() {
    if (!rawFile || !pdfInfo) return;

    // Odśwież historię z localStorage
    const history = getPdfImportHistory(pet.id, rawSha256);
    setPdfHistory(history);

    const suggested = getSuggestedNextPages(pdfInfo.pageCount, history, MAX_DISCHARGE_PAGES);
    setSelectedPages(suggested.pages);
    if (suggested.pages.length > 0) {
      setPage(suggested.pages[0]);
    }

    setPreview(false);
    setActiveTab("labs");
    setDischarge(null);
    setSaveResult(null);
    setFile(null);
    setActivePagesInfo(null);
    setStep("configure");
  }

  function toggleReport(id: string) {
    if (!discharge) return;
    setDischarge({
      ...discharge,
      lab_reports: discharge.lab_reports.map((r) =>
        r.id === id ? { ...r, selected: !r.selected } : r,
      ),
    });
  }

  function toggleEvent(id: string) {
    if (!discharge) return;
    setDischarge({
      ...discharge,
      clinical_events: discharge.clinical_events.map((e) =>
        e.id === id ? { ...e, selected: !e.selected } : e,
      ),
    });
  }

  function toggleMeasurement(id: string) {
    if (!discharge) return;
    setDischarge({
      ...discharge,
      measurements: discharge.measurements.map((m) =>
        m.id === id ? { ...m, selected: !m.selected } : m,
      ),
    });
  }

  function toggleAllInTab(tab: TabKey, selected: boolean) {
    if (!discharge) return;
    if (tab === "labs") {
      setDischarge({
        ...discharge,
        lab_reports: discharge.lab_reports.map((r) => ({ ...r, selected })),
      });
    } else if (tab === "events") {
      setDischarge({
        ...discharge,
        clinical_events: discharge.clinical_events.map((e) => ({ ...e, selected })),
      });
    } else if (tab === "weights") {
      setDischarge({
        ...discharge,
        measurements: discharge.measurements.map((m) => ({ ...m, selected })),
      });
    }
  }

  async function handleConfirmImport() {
    if (!discharge || !file || !sha256 || saving) return;
    setSaving(true);
    setError(null);

    try {
      let effectiveHouseholdId = householdId || pet.gospodarstwo_id || petDetails.gospodarstwo_id;
      if (!effectiveHouseholdId) {
        const client = createClient();
        const { data: petRow, error: petErr } = await client
          .from("zwierze")
          .select("gospodarstwo_id, imie")
          .eq("id", pet.id)
          .maybeSingle();
        if (petErr) throw petErr;
        effectiveHouseholdId = petRow?.gospodarstwo_id;
        if (petRow?.imie && !petDetails.imie) {
          setPetDetails((prev) => ({ ...prev, imie: petRow.imie }));
        }
      }

      if (!effectiveHouseholdId) {
        throw new Error(
          pl ? "Brak identyfikatora gospodarstwa domowego." : "Missing household ID.",
        );
      }

      const res = await commitDischargeBatchImport({
        petId: pet.id,
        householdId: effectiveHouseholdId,
        file,
        sha256,
        state: discharge,
        locale,
      });

      // Zapisz zaimportowane strony w historii przeglądarki
      if (activePagesInfo && rawSha256) {
        const updatedHistory = recordPdfImportPages(
          pet.id,
          rawSha256,
          rawFile?.name || file.name,
          activePagesInfo.pages,
        );
        if (updatedHistory) setPdfHistory(updatedHistory);
      }

      setSaveResult(res);
      setStep("success");
      trackFlow("discharge_import_complete");
    } catch (err) {
      trackFlow("discharge_import_error", { stage: "commit" });
      const msg = err instanceof Error ? err.message : String(err);
      setError(
        msg ||
          (pl
            ? "Wystąpił błąd podczas zapisywania danych do kartoteki."
            : "An error occurred while saving records to the pet profile."),
      );
    } finally {
      setSaving(false);
    }
  }

  const selectedLabsCount = discharge?.lab_reports.filter((r) => r.selected).length ?? 0;
  const totalLabsCount = discharge?.lab_reports.length ?? 0;

  const selectedEventsCount = discharge?.clinical_events.filter((e) => e.selected).length ?? 0;
  const totalEventsCount = discharge?.clinical_events.length ?? 0;

  const selectedWeightsCount =
    discharge?.measurements.filter((m) => m.selected).length ?? 0;
  const totalWeightsCount =
    discharge?.measurements.length ?? 0;

  const totalSelected = selectedLabsCount + selectedEventsCount + selectedWeightsCount;

  const effectivePetName = petDetails.imie || pet.imie;

  const isNameMismatch = Boolean(
    discharge?.patient_name &&
      effectivePetName &&
      !discharge.patient_name.toLowerCase().includes(effectivePetName.toLowerCase()) &&
      !effectivePetName.toLowerCase().includes(discharge.patient_name.toLowerCase()),
  );

  const importedSet = new Set(pdfHistory?.allImportedPages || []);
  const selectedSet = new Set(selectedPages);
  const pendingPages = Array.from({ length: pdfInfo?.pageCount ?? 0 }, (_, i) => i + 1)
    .filter(n => !selectedSet.has(n) && !importedSet.has(n));
  const totalPagesCount = pdfInfo?.pageCount || 0;
  const remainingPagesCount = Math.max(0, totalPagesCount - importedSet.size);
  const hasRemainingUnimportedPages = totalPagesCount > 0 && remainingPagesCount > 0;
  const isAllPagesAlreadyImported =
    totalPagesCount > 0 &&
    Boolean(pdfHistory && pdfHistory.allImportedPages.length > 0) &&
    !hasRemainingUnimportedPages;

  return (
    <section className="discharge-page" aria-labelledby={titleId}>
      <div className="discharge-page-inner" key={step}>
        <header className="discharge-dialog-header">
          <div>
            <h1 id={titleId} className="discharge-dialog-title">
              {step === "review" ? (pl ? "Sprawdź odczytane wpisy" : "Review entries") : (pl ? "Import wypisu" : "Import discharge")}
            </h1>
            <p className="discharge-dialog-subtitle">{pet.imie}</p>
          </div>
          <button
            type="button"
            className="discharge-close-btn"
            onClick={onClose}
            disabled={saving || step === "analyzing"}
            aria-label={pl ? "Zamknij" : "Close"}
          >
            <IconX size={18} aria-hidden="true" />
          </button>
        </header>

        {/* Error notification */}
        {error && (
          <div className="discharge-error-banner" role="alert">
            <IconAlertCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Krok 1: Wgrywanie pliku */}
        {step === "upload" && (
          <div className="discharge-upload-step">
            <div
              className={`discharge-dropzone${isDragging ? " is-dragging" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => { if (!isInspecting) fileInputRef.current?.click(); }}
            >
              <input
                ref={fileInputRef}
                type="file"
                disabled={isInspecting}
                aria-label={pl ? "Wybierz wypis PDF" : "Choose discharge PDF"}
                accept="application/pdf"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileProcess(f);
                }}
              />
              <div className="discharge-dropzone-icon">
                {isInspecting ? (
                  <IconSparkles size={36} className="discharge-spinner-pulse" aria-hidden="true" />
                ) : (
                  <IconUpload size={36} aria-hidden="true" />
                )}
              </div>
              <h3>
                {isInspecting
                  ? pl
                    ? "Sprawdzanie pliku PDF…"
                    : "Inspecting PDF file…"
                  : pl
                    ? "Przeciągnij lub kliknij, aby wgrać wypis"
                    : "Drag & drop or click to upload a discharge PDF"}
              </h3>
              <p>
                {pl
                  ? `Obsługujemy wielostronicowe pliki PDF (np. z Klinika XP, Provet, Vet-Gabinet) do 12 MB. Jednorazowy limit analizy to ${MAX_DISCHARGE_PAGES} stron.`
                  : `Supports multi-page PDF files (e.g. from clinic software) up to 12 MB. Single-batch analysis limit is ${MAX_DISCHARGE_PAGES} pages.`}
              </p>
              <div className="discharge-dropzone-features">
                <span>
                  {pl ? "🩺 Badania krwi, moczu i USG" : "🩺 Blood, urine & ultrasound reports"}
                </span>
                <span>
                  {pl ? "📋 Wizyty i zalecenia lekarza" : "📋 Clinic visits & vet recommendations"}
                </span>
                <span>
                  {pl ? "⚖️ Chronologiczne pomiary wagi" : "⚖️ Chronological weight logs"}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Krok 1.5: Konfiguracja i wybór stron (Configure Step) */}
        {step === "configure" && pdfInfo && rawFile && (
          <>
            <div className="discharge-configuration">
              <p className="discharge-filename"><strong>{rawFile.name}</strong> · {pdfInfo.pageCount} {formatPagesCount(pdfInfo.pageCount, pl)}</p>
              <div className="discharge-view-switch" role="group" aria-label={pl ? "Widok dokumentu" : "Document view"}>
                <Button variant={preview ? "ghost" : "secondary"} aria-pressed={!preview} onClick={() => setPreview(false)}>{pl ? "Podsumowanie" : "Summary"}</Button>
                <Button variant={preview ? "secondary" : "ghost"} aria-pressed={preview} onClick={() => setPreview(true)}>{pl ? "Podgląd" : "Preview"}</Button>
              </div>
              {preview ? <>
                <div className="discharge-page-nav">
                  <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>{pl ? "Poprzednia" : "Previous"}</Button>
                  <span>{page} / {pdfInfo.pageCount}</span>
                  <Button variant="secondary" disabled={page === pdfInfo.pageCount} onClick={() => setPage(page + 1)}>{pl ? "Następna" : "Next"}</Button>
                </div>
                <label className="discharge-include"><input type="checkbox" checked={selectedSet.has(page)} disabled={isAllPagesAlreadyImported} onChange={() => handleTogglePage(page)} />
                  {pl ? "Uwzględnij tę stronę" : "Include this page"}
                  {importedSet.has(page) && (pl ? " · już zaimportowana" : " · already imported")}
                </label>
                <DischargePdfPageViewer file={rawFile} page={page} />
              </> : <>
                {isAllPagesAlreadyImported ? <h2>{pl ? "Ten dokument jest już w kartotece" : "This document has already been imported"}</h2> : <>
                  <h2>{selectedPages.length === pdfInfo.pageCount
                    ? (pl ? `Wybrano cały wypis · ${selectedPages.length} z ${pdfInfo.pageCount} stron` : `Entire discharge selected · ${selectedPages.length} of ${pdfInfo.pageCount} pages`)
                    : (pl ? `Wybrano: ${formatPagesSummary(selectedPages, true)} z ${pdfInfo.pageCount}` : `Selected: ${formatPagesSummary(selectedPages, false)} of ${pdfInfo.pageCount}`)}</h2>
                  {pendingPages.length > 0 && <p>{pl ? "Do kolejnej tury: " : "For a later batch: "}{formatPagesSummary(pendingPages, pl)}.</p>}
                  <Button variant="secondary" onClick={() => setPreview(true)}>{pl ? "Zmień wybór stron" : "Change page selection"}</Button>
                </>}
                <Button variant="ghost" onClick={() => { setError(null); setFileToInspect(null); setStep("upload"); }}>{pl ? "Wybierz inny plik" : "Choose another file"}</Button>
              </>}
            </div>
            {!isAllPagesAlreadyImported && <footer className="discharge-action-bar">
              <Button disabled={!selectedPages.length} onClick={() => void handleStartExtraction()}>
                {pl ? `Odczytaj ${selectedPages.length} ${formatPagesCount(selectedPages.length, true, true)}` : `Read ${selectedPages.length} ${formatPagesCount(selectedPages.length, false)}`}
              </Button>
            </footer>}
          </>
        )}

        {/* Krok 2: Analiza AI */}
        {step === "analyzing" && (
          <div className="discharge-analyzing-step">
            <div className="discharge-spinner-pulse" aria-hidden="true">
              <IconSparkles size={32} />
            </div>
            <h3>
              {pl
                ? "Sztuczna inteligencja analizuje dokument…"
                : "AI is analyzing the document…"}
            </h3>
            <p className="discharge-analyzing-hint">
              {pl
                ? "Wielostronicowe wypisy analizujemy za pomocą multimodalnego modelu Gemini."
                : "Multi-page discharge summaries are analyzed using the multimodal Gemini model."}
            </p>
            <ul className="discharge-analyzing-steps">
              <li className="is-active">
                {pl ? "Wczytywanie stron dokumentu" : "Loading document pages"} ({file?.name}
                {activePagesInfo && (
                  <span>
                    , {formatPagesSummary(activePagesInfo.pages, pl)}{" "}
                    {pl ? "z" : "of"} {activePagesInfo.total}
                  </span>
                )}
                )
              </li>
              <li className="is-active">
                {pl
                  ? "Wyodrębnianie dat, parametrów laboratoryjnych i opisów USG"
                  : "Extracting dates, lab parameters, and ultrasound notes"}
              </li>
              <li className="is-active">
                {pl
                  ? "Weryfikacja ciągłości badań i pomiarów wagi"
                  : "Verifying test continuity and weight measurements"}
              </li>
            </ul>
          </div>
        )}

        {/* Krok 3: Weryfikacja i podgląd (Review Wizard) */}
        {step === "review" && discharge && (
          <>
          <div className="discharge-review-step">
            {/* Ostrzeżenie o ucięciu badania na granicy stron (Boundary Alert) */}
            {discharge.boundary_alert?.has_cut_off_at_end && (
              <div className="discharge-boundary-alert-banner" role="alert">
                <IconAlertTriangle size={22} className="text-amber-800 shrink-0" aria-hidden="true" />
                <div>
                  <strong>
                    {pl
                      ? "Uwaga: badanie ucięte na końcu wybranego fragmentu!"
                      : "Warning: a test is cut off at the end of the selected pages!"}
                  </strong>
                  <p>{discharge.boundary_alert.cut_off_description}</p>
                  {activePagesInfo && activePagesInfo.pages.at(-1)! < activePagesInfo.total && <p>
                    {pl ? "Kolejną turę zacznij od strony " : "Start the next batch at page "}{activePagesInfo.pages.at(-1)}.
                  </p>}
                </div>
              </div>
            )}

            {/* Ostrzeżenie o niezgodności imienia pupila */}
            {isNameMismatch && (
              <div className="discharge-warning-banner">
                <IconAlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>{pl ? "Uwaga dotycząca pacjenta:" : "Patient mismatch warning:"}</strong>
                  <p>
                    {pl ? (
                      <>
                        Dokument wskazuje pacjenta <strong>&quot;{discharge.patient_name}&quot;</strong>,
                        podczas gdy aktualna kartoteka należy do pupila{" "}
                        <strong>&quot;{effectivePetName || pet.imie || "pupila"}&quot;</strong>.
                        Upewnij się, że wgrywasz właściwy dokument.
                      </>
                    ) : (
                      <>
                        The document names patient <strong>&quot;{discharge.patient_name}&quot;</strong>,
                        while the current profile belongs to{" "}
                        <strong>&quot;{effectivePetName || pet.imie || "this pet"}&quot;</strong>.
                        Make sure you are uploading the right file.
                      </>
                    )}
                  </p>
                </div>
              </div>
            )}

            {/* Karta podsumowania wypisu */}
            <div className="discharge-summary-card">
              <div className="discharge-summary-meta">
                {discharge.clinic_name && (
                  <span className="discharge-meta-item">
                    🏥 <strong>{discharge.clinic_name}</strong>
                  </span>
                )}
                {discharge.patient_name && (
                  <span className="discharge-meta-item">
                    🐾 {pl ? "Pacjent" : "Patient"}: <strong>{discharge.patient_name}</strong>
                  </span>
                )}
                {activePagesInfo && (
                  <span className="discharge-range-badge">
                    📄 {formatPagesSummary(activePagesInfo.pages, pl)}{" "}
                    {pl ? "z" : "of"} {activePagesInfo.total}
                  </span>
                )}
              </div>
              {discharge.summary && (
                <details><summary>{pl ? "Pokaż opis" : "Show summary"}</summary>
                  <p className="discharge-summary-text">{discharge.summary}</p>
                </details>
              )}
            </div>

            {/* Nawigacja po zakładkach */}
            <div className="discharge-tabs-nav" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "labs"}
                className={`discharge-tab-btn${activeTab === "labs" ? " is-active" : ""}`}
                onClick={() => setActiveTab("labs")}
              >
                <IconFlask size={16} aria-hidden="true" />
                <span>{pl ? "Badania laboratoryjne & USG" : "Lab & Imaging Reports"}</span>
                <span className="discharge-tab-count">
                  {selectedLabsCount}/{totalLabsCount}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "events"}
                className={`discharge-tab-btn${activeTab === "events" ? " is-active" : ""}`}
                onClick={() => setActiveTab("events")}
              >
                <IconStethoscope size={16} aria-hidden="true" />
                <span>{pl ? "Wizyty & Zalecenia" : "Visits & Notes"}</span>
                <span className="discharge-tab-count">
                  {selectedEventsCount}/{totalEventsCount}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "weights"}
                className={`discharge-tab-btn${activeTab === "weights" ? " is-active" : ""}`}
                onClick={() => setActiveTab("weights")}
              >
                <IconScale size={16} aria-hidden="true" />
                <span>{pl ? "Waga & Pomiary" : "Weight & Vitals"}</span>
                <span className="discharge-tab-count">
                  {selectedWeightsCount}/{totalWeightsCount}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "meds"}
                className={`discharge-tab-btn${activeTab === "meds" ? " is-active" : ""}`}
                onClick={() => setActiveTab("meds")}
              >
                <IconPill size={16} aria-hidden="true" />
                <span>{pl ? "Zalecane leki" : "Prescribed Meds"}</span>
                <span className="discharge-tab-count">{discharge.medications.length}</span>
              </button>
            </div>

            {/* Zawartość wybranej zakładki */}
            <div className="discharge-tab-content">
              {/* TAB 1: Badania */}
              {activeTab === "labs" && (
                <div className="discharge-tab-pane">
                  <div className="discharge-tab-header">
                    <p className="discharge-tab-description">
                      {pl ? (
                        <>
                          Wykryto <strong>{totalLabsCount}</strong> badań. Zaznacz pozycje, które chcesz
                          zapisać jako oficjalne wyniki w sekcji Badań.
                        </>
                      ) : (
                        <>
                          Found <strong>{totalLabsCount}</strong> reports. Select the items to save in
                          the Lab Results section.
                        </>
                      )}
                    </p>
                    <div className="discharge-tab-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => toggleAllInTab("labs", true)}
                      >
                        {pl ? "Zaznacz wszystkie" : "Select all"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => toggleAllInTab("labs", false)}
                      >
                        {pl ? "Odznacz" : "Clear"}
                      </Button>
                    </div>
                  </div>

                  {discharge.lab_reports.length === 0 ? (
                    <p className="discharge-empty-hint">
                      {pl
                        ? "Brak wyodrębnionych badań w tym fragmencie dokumentu."
                        : "No lab or imaging reports extracted from these pages."}
                    </p>
                  ) : (
                    <div className="discharge-items-list">
                      {discharge.lab_reports.map((report) => {
                        const isExpanded = expandedReportId === report.id;
                        return (
                          <div
                            key={report.id}
                            className={`discharge-item-card${report.selected ? " is-selected" : ""}`}
                          >
                            <div className="discharge-item-header">
                              <label className="discharge-checkbox-label">
                                <input
                                  type="checkbox"
                                  checked={report.selected}
                                  onChange={() => toggleReport(report.id)}
                                />
                                <div>
                                  <strong className="discharge-item-title">{report.title}</strong>
                                  <div className="discharge-item-meta">
                                    <span>📅 {report.date}</span>
                                    {report.laboratory && <span>🔬 {report.laboratory}</span>}
                                    {report.doctor && <span>👨‍⚕️ {report.doctor}</span>}
                                    <span className="discharge-param-count">
                                      {report.parameters.length > 0
                                        ? pl
                                          ? `${report.parameters.length} parametrów`
                                          : `${report.parameters.length} parameters`
                                        : pl
                                          ? "Opis USG / obrazowe"
                                          : "Ultrasound / imaging note"}
                                    </span>
                                  </div>
                                </div>
                              </label>
                              <button
                                type="button"
                                className="discharge-expand-btn"
                                onClick={() =>
                                  setExpandedReportId(isExpanded ? null : report.id)
                                }
                                aria-label={
                                  isExpanded
                                    ? pl
                                      ? "Zwiń szczegóły"
                                      : "Collapse details"
                                    : pl
                                      ? "Rozwiń szczegóły"
                                      : "Expand details"
                                }
                              >
                                {isExpanded ? (
                                  <IconChevronUp size={18} />
                                ) : (
                                  <IconChevronDown size={18} />
                                )}
                              </button>
                            </div>

                            {/* Szczegóły badania */}
                            {isExpanded && (
                              <div className="discharge-item-details">
                                {report.ai_interpretation && (
                                  <div className="discharge-ai-note">
                                    <IconSparkles size={16} />
                                    <span>{report.ai_interpretation}</span>
                                  </div>
                                )}
                                {report.parameters.length > 0 && (
                                  <div className="discharge-table-wrapper">
                                    <table className="discharge-params-table">
                                      <thead>
                                        <tr>
                                          <th>{pl ? "Wskaźnik" : "Parameter"}</th>
                                          <th>{pl ? "Wartość" : "Value"}</th>
                                          <th>{pl ? "Norma" : "Reference"}</th>
                                          <th>{pl ? "Jednostka" : "Unit"}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {report.parameters.map((param, pIdx) => (
                                          <tr key={`${param.name}-${pIdx}`}>
                                            <td>
                                              <strong>{param.name}</strong>
                                            </td>
                                            <td>{param.value}</td>
                                            <td>{param.reference || "—"}</td>
                                            <td>{param.unit || "—"}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                                {report.notes && (
                                  <div className="discharge-text-notes">
                                    <strong>
                                      {pl ? "Opis / Wnioski lekarza:" : "Findings / Vet notes:"}
                                    </strong>
                                    <FormattedMedicalText text={report.notes} />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Wizyty */}
              {activeTab === "events" && (
                <div className="discharge-tab-pane">
                  <div className="discharge-tab-header">
                    <p className="discharge-tab-description">
                      {pl ? (
                        <>
                          Wykryto <strong>{totalEventsCount}</strong> wizyt leczniczych. Zostaną dodane
                          jako chronologiczne wpisy do Osi Czasu Zdrowia.
                        </>
                      ) : (
                        <>
                          Found <strong>{totalEventsCount}</strong> clinic events. They will be added
                          chronologically to the Health Timeline.
                        </>
                      )}
                    </p>
                    <div className="discharge-tab-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => toggleAllInTab("events", true)}
                      >
                        {pl ? "Zaznacz wszystkie" : "Select all"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => toggleAllInTab("events", false)}
                      >
                        {pl ? "Odznacz" : "Clear"}
                      </Button>
                    </div>
                  </div>

                  {discharge.clinical_events.length === 0 ? (
                    <p className="discharge-empty-hint">
                      {pl
                        ? "Brak zarejestrowanych wizyt w tym dokumencie."
                        : "No clinic visits found in this document."}
                    </p>
                  ) : (
                    <div className="discharge-items-list">
                      {discharge.clinical_events.map((event) => {
                        const isExpanded = expandedEventId === event.id;
                        return (
                          <div
                            key={event.id}
                            className={`discharge-item-card${event.selected ? " is-selected" : ""}`}
                          >
                            <div className="discharge-item-header">
                              <label className="discharge-checkbox-label">
                                <input
                                  type="checkbox"
                                  checked={event.selected}
                                  onChange={() => toggleEvent(event.id)}
                                />
                                <div>
                                  <strong className="discharge-item-title">{event.title}</strong>
                                  <div className="discharge-item-meta">
                                    <span>📅 {event.date}</span>
                                    {event.clinic && <span>🏥 {event.clinic}</span>}
                                    {event.doctor && <span>👨‍⚕️ {event.doctor}</span>}
                                    <span className="discharge-category-pill">
                                      {event.category === "vaccination"
                                        ? pl
                                          ? "Szczepienie"
                                          : "Vaccination"
                                        : event.category === "prevention"
                                          ? pl
                                            ? "Profilaktyka"
                                            : "Prevention"
                                          : pl
                                            ? "Wizyta lecznicza"
                                            : "Clinic visit"}
                                    </span>
                                  </div>
                                </div>
                              </label>
                              {event.description && (
                                <button
                                  type="button"
                                  className="discharge-expand-btn"
                                  onClick={() =>
                                    setExpandedEventId(isExpanded ? null : event.id)
                                  }
                                  aria-label={
                                    isExpanded
                                      ? pl
                                        ? "Zwiń opis"
                                        : "Collapse description"
                                      : pl
                                        ? "Rozwiń opis"
                                        : "Expand description"
                                  }
                                >
                                  {isExpanded ? (
                                    <IconChevronUp size={18} />
                                  ) : (
                                    <IconChevronDown size={18} />
                                  )}
                                </button>
                              )}
                            </div>

                            {isExpanded && event.description && (
                              <div className="discharge-item-details">
                                <div className="discharge-text-notes">
                                  <strong>
                                    {pl
                                      ? "Przebieg wizyty i zalecenia:"
                                      : "Visit notes & recommendations:"}
                                  </strong>
                                  <FormattedMedicalText text={event.description} />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Waga & Pomiary */}
              {activeTab === "weights" && (
                <div className="discharge-tab-pane">
                  <div className="discharge-tab-header">
                    <p className="discharge-tab-description">
                      {pl ? (
                        <>
                          Wykryto <strong>{totalWeightsCount}</strong> pomiarów (waga, ciśnienie, temperatura) w dokumentacji.
                          Zostaną zsynchronizowane z profilem zdrowia pupila.
                        </>
                      ) : (
                        <>
                          Found <strong>{totalWeightsCount}</strong> measurements (weight, blood pressure, temperature).
                          They will be synced to the pet&apos;s health profile.
                        </>
                      )}
                    </p>
                    <div className="discharge-tab-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => toggleAllInTab("weights", true)}
                      >
                        {pl ? "Zaznacz wszystkie" : "Select all"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => toggleAllInTab("weights", false)}
                      >
                        {pl ? "Odznacz" : "Clear"}
                      </Button>
                    </div>
                  </div>

                  {discharge.measurements.length === 0 ? (
                    <p className="discharge-empty-hint">
                      {pl
                        ? "Brak zarejestrowanych pomiarów w tym dokumencie."
                        : "No measurements found in this document."}
                    </p>
                  ) : (
                    <div className="discharge-weights-grid">
                      {discharge.measurements.map((meas) => {
                        const icon =
                          meas.type === "blood_pressure" ? "🩺 " : meas.type === "temperature" ? "🌡️ " : "⚖️ ";
                        const label =
                          meas.type === "blood_pressure"
                            ? meas.raw_value
                              ? `${pl ? "Ciśnienie" : "BP"}: ${meas.raw_value}`
                              : `${meas.value} mmHg`
                            : meas.type === "temperature"
                              ? meas.raw_value
                                ? `Temp: ${meas.raw_value}`
                                : `${meas.value} °C`
                              : meas.value
                                ? `${meas.value} kg`
                                : meas.raw_value;

                        return (
                          <label
                            key={meas.id}
                            className={`discharge-weight-chip${meas.selected ? " is-selected" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={meas.selected}
                              onChange={() => toggleMeasurement(meas.id)}
                            />
                            <div>
                              <span className="discharge-weight-value">
                                {icon}{label}
                              </span>
                              <span className="discharge-weight-date">📅 {meas.date}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: Leki */}
              {activeTab === "meds" && (
                <div className="discharge-tab-pane">
                  <div className="discharge-tab-header">
                    <p className="discharge-tab-description">
                      {pl
                        ? "Zalecane lub wydane leki w wypisie leczniczym (informacyjnie):"
                        : "Medications prescribed or dispensed in the discharge (informational):"}
                    </p>
                  </div>

                  {discharge.medications.length === 0 ? (
                    <p className="discharge-empty-hint">
                      {pl
                        ? "Brak zaleceń lekowych w tym dokumencie."
                        : "No medication recommendations found in this document."}
                    </p>
                  ) : (
                    <div className="discharge-items-list">
                      {discharge.medications.map((med, mIdx) => (
                        <div key={`${med.name}-${mIdx}`} className="discharge-med-card">
                          <div className="discharge-med-header">
                            <IconPill size={20} className="text-emerald-700" />
                            <strong>{med.name}</strong>
                          </div>
                          <div className="discharge-med-body">
                            {med.dosage && (
                              <div>
                                <strong>{pl ? "Dawka:" : "Dosage:"}</strong> {med.dosage}
                              </div>
                            )}
                            {med.frequency && (
                              <div>
                                <strong>{pl ? "Częstotliwość:" : "Frequency:"}</strong>{" "}
                                {med.frequency}
                              </div>
                            )}
                            {med.instructions && (
                              <div>
                                <strong>{pl ? "Zalecenia:" : "Instructions:"}</strong>{" "}
                                {med.instructions}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>
            <footer className="discharge-action-bar">
                <Button
                  type="button"
                  variant="primary"
                  disabled={saving || totalSelected === 0}
                  onClick={() => void handleConfirmImport()}
                >
                  {saving
                    ? pl
                      ? "Zapisywanie w kartotece…"
                      : "Saving to profile…"
                    : pl
                      ? `Zapisz wybrane wpisy (${totalSelected})`
                      : `Save selected entries (${totalSelected})`}
                </Button>
            </footer>
          </>
        )}

        {/* Krok 4: Sukces */}
        {step === "success" && (
          <div className="discharge-success-step">
            <div className="discharge-success-icon" aria-hidden="true">
              <IconCheck size={40} />
            </div>
            <h3>
              {pl
                ? "Wypis został pomyślnie zaimportowany!"
                : "Discharge imported successfully!"}
            </h3>
            <p className="discharge-success-stats">
              {pl ? "Zaktualizowano profil pupila o:" : "Updated pet profile with:"}
            </p>
            <div className="discharge-success-badges">
              <div className="discharge-stat-badge">
                <strong>{saveResult?.reports_count ?? 0}</strong>
                <span>{pl ? "badań laboratoryjnych / USG" : "lab / imaging reports"}</span>
              </div>
              <div className="discharge-stat-badge">
                <strong>{saveResult?.events_count ?? 0}</strong>
                <span>{pl ? "wpisów w Osi Czasu" : "timeline entries"}</span>
              </div>
              <div className="discharge-stat-badge">
                <strong>{(saveResult?.weights_count ?? 0) + (saveResult?.vitals_count ?? 0)}</strong>
                <span>{pl ? "pomiarów masy i parametrów" : "weight & vital logs"}</span>
              </div>
            </div>

            {/* Opcja kontynuacji kolejnej części jeśli dokument miał więcej stron */}
            {hasRemainingUnimportedPages && (
              <div className="discharge-remaining-chunk-banner">
                <div>
                  <strong>
                    {pl
                      ? "Dostępne kolejne strony dokumentu!"
                      : "More pages available in this document!"}
                  </strong>
                  <p>
                    {pl
                      ? `W pliku pozostały jeszcze niezaimportowane strony (pozostało ${remainingPagesCount} ${formatPagesCount(remainingPagesCount, true)}). Aplikacja zapamiętała już wybrane wcześniej strony.`
                      : `There are still unimported pages left in this file (${remainingPagesCount} ${formatPagesCount(remainingPagesCount, false)} remaining). The app remembered previously imported pages.`}
                  </p>
                </div>
                <Button type="button" variant="secondary" onClick={handleNextChunkImport}>
                  <span>{pl ? "Zaimportuj pozostałe strony" : "Import remaining pages"}</span>
                  <IconArrowRight size={16} aria-hidden="true" />
                </Button>
              </div>
            )}

            <div className="discharge-success-actions">
              <Button
                type="button"
                variant="primary"
                onClick={onClose}
              >
                {pl ? "Przejdź do kartoteki pupila" : "Go to pet profile"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
