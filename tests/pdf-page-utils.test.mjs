import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  computePageChunks,
  inspectPdf,
  slicePdfPages,
  sliceSelectedPdfPages,
} from '../src/features/medical/pdf-page-utils.ts';

async function createSamplePdf(pageCount) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage();
  }
  const bytes = await doc.save();
  return new File([bytes], 'sample.pdf', { type: 'application/pdf' });
}

test('computePageChunks creates correct single chunk for <= 10 pages', () => {
  const chunks = computePageChunks(8, 10);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].start, 1);
  assert.equal(chunks[0].end, 8);
  assert.equal(chunks[0].pageCount, 8);
  assert.equal(chunks[0].label, 'Wszystkie strony (1–8)');
});

test('computePageChunks creates sequential chunks for > 10 pages', () => {
  const chunks = computePageChunks(16, 10);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].start, 1);
  assert.equal(chunks[0].end, 10);
  assert.equal(chunks[0].pageCount, 10);
  assert.equal(chunks[0].label, 'Część 1 (strony 1–10)');

  assert.equal(chunks[1].start, 11);
  assert.equal(chunks[1].end, 16);
  assert.equal(chunks[1].pageCount, 6);
  assert.equal(chunks[1].label, 'Część 2 (strony 11–16)');
});

test('inspectPdf counts pages accurately', async () => {
  const pdfFile = await createSamplePdf(7);
  const info = await inspectPdf(pdfFile);
  assert.equal(info.pageCount, 7);
  assert.equal(info.name, 'sample.pdf');
});

test('slicePdfPages returns identical file if full range requested', async () => {
  const pdfFile = await createSamplePdf(10);
  const result = await slicePdfPages(pdfFile, 1, 10);
  assert.equal(result, pdfFile);
});

test('slicePdfPages cuts sub-range of pages', async () => {
  const pdfFile = await createSamplePdf(16);
  const sliced = await slicePdfPages(pdfFile, 3, 7);
  const info = await inspectPdf(sliced);
  assert.equal(info.pageCount, 5);
  assert.equal(sliced.name, 'sample_strony_3-7.pdf');
});

test('slicePdfPages rejects ranges exceeding MAX_DISCHARGE_PAGES or bounds', async () => {
  const pdfFile = await createSamplePdf(15);
  await assert.rejects(
    () => slicePdfPages(pdfFile, 1, 21),
    /Maksymalny dopuszczalny limit/
  );
  await assert.rejects(
    () => slicePdfPages(pdfFile, 0, 5),
    /Początkowa strona nie może być mniejsza niż 1/
  );
  await assert.rejects(
    () => slicePdfPages(pdfFile, 5, 2),
    /Strona końcowa nie może być mniejsza/
  );
  await assert.rejects(
    () => slicePdfPages(pdfFile, 10, 16),
    /przekracza liczbę stron/
  );
});

test('sliceSelectedPdfPages extracts arbitrary non-contiguous pages', async () => {
  const pdfFile = await createSamplePdf(16);
  // Pick arbitrary pages: 2, 5, 8, 12
  const sliced = await sliceSelectedPdfPages(pdfFile, [8, 2, 12, 5, 2]); // duplicate 2 and out-of-order
  const info = await inspectPdf(sliced);
  assert.equal(info.pageCount, 4);
  assert.equal(sliced.name, 'sample_wybrane_2_5_8_12.pdf');
});

test('sliceSelectedPdfPages returns original file when all 20 pages selected', async () => {
  const pdfFile = await createSamplePdf(20);
  const sliced = await sliceSelectedPdfPages(pdfFile, Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(sliced, pdfFile);
});

test('sliceSelectedPdfPages rejects empty, out-of-bounds, or > 20 pages', async () => {
  const pdfFile = await createSamplePdf(15);
  await assert.rejects(
    () => sliceSelectedPdfPages(pdfFile, []),
    /Wybierz przynajmniej jedną stronę/
  );
  await assert.rejects(
    () => sliceSelectedPdfPages(pdfFile, Array.from({ length: 21 }, (_, i) => i + 1)),
    /Maksymalny dopuszczalny limit to 20 stron/
  );
  await assert.rejects(
    () => sliceSelectedPdfPages(pdfFile, [1, 20]),
    /przekracza liczbę stron/
  );
});
