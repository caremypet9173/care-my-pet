"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useLocale } from "next-intl";

export function DischargePdfPageViewer({ file, page }: { file: File; page: number }) {
  const pl = useLocale() === "pl";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Załaduj dokument z obiektu File (jako blob URL)
  useEffect(() => {
    let active = true;
    let destroy: (() => void) | undefined;
    const blobUrl = URL.createObjectURL(file);

    import("pdfjs-dist")
      .then((pdf) => {
        if (!active) return;
        pdf.GlobalWorkerOptions.workerSrc = `/pdf-worker/${pdf.version}/pdf.worker.min.mjs`;
        const task = pdf.getDocument({
          url: blobUrl,
          useSystemFonts: true,
          disableAutoFetch: true,
          disableStream: true,
        });
        destroy = () => {
          void task.destroy();
        };
        return task.promise.then((loadedDoc) => {
          if (!active) return;
          setDoc(loadedDoc);
          setLoading(false);
        });
      })
      .catch((err) => {
        console.error("[DischargePdfPageViewer] load error:", err);
        if (active) {
          setError(true);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      destroy?.();
      URL.revokeObjectURL(blobUrl);
    };
  }, [file]);


  useEffect(() => {
    if (!doc) return;
    let active = true;
    let task: RenderTask | undefined;
    doc.getPage(page).then(async pdfPage => {
      const canvas = canvasRef.current;
      if (!active || !canvas) return;
      const base = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: Math.min(2, 1600 / Math.max(base.width, base.height)) });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      task = pdfPage.render({ canvas, viewport });
      await task.promise;
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; task?.cancel(); };
  }, [doc, page]);

  return <>
    {loading && <p role="status">{pl ? "Wczytywanie podglądu…" : "Loading preview…"}</p>}
    {error && <p role="alert">{pl ? "Nie udało się wyświetlić podglądu strony." : "Could not display this page."}</p>}
    <canvas key={page} ref={canvasRef} hidden={loading || error} role="img"
      aria-label={pl ? `Strona ${page}` : `Page ${page}`} />
  </>;
}
