import { useEffect, useRef, useState } from "react";
import { Minus, Plus, ScanLine } from "lucide-react";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

function PdfPage({ page, pdfjs, scale, total }) {
  const surface = useRef(null);
  const [failed, setFailed] = useState(false);
  const [links, setLinks] = useState([]);
  const viewport = page.getViewport({ scale });

  useEffect(() => {
    let active = true;
    let textLayer;
    const host = surface.current;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const text = document.createElement("div");
    text.className = "cv-text-layer";
    text.style.setProperty("--total-scale-factor", viewport.scale);
    host.replaceChildren(canvas, text);
    const density = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.ceil(viewport.width * density);
    canvas.height = Math.ceil(viewport.height * density);
    const render = page.render({
      canvasContext: canvas.getContext("2d"), viewport,
      transform: [density, 0, 0, density, 0, 0],
    });
    setFailed(false);
    setLinks([]);
    async function finishPage() {
      try {
        await render.promise;
        const content = await page.getTextContent();
        if (!active) return;
        textLayer = new pdfjs.TextLayer({ textContentSource: content, container: text, viewport });
        await textLayer.render();
        const annotations = await page.getAnnotations();
        if (!active) return;
        setLinks(annotations.filter((item) => item.url && /^(https?:|mailto:)/i.test(item.url)).map((item) => {
          const [a, b, c, d, e, f] = viewport.transform;
          const [left, bottom, right, top] = item.rect;
          const [x1, y1, x2, y2] = [a * left + c * bottom + e, b * left + d * bottom + f, a * right + c * top + e, b * right + d * top + f];
          return { id: item.id, url: item.url, left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
        }));
      } catch (error) {
        if (active && error.name !== "RenderingCancelledException") { console.error("CV page failed:", error); setFailed(true); }
      }
    }
    finishPage();
    return () => { active = false; render.cancel(); textLayer?.cancel(); };
  }, [page, pdfjs, scale]);

  return (
    <figure className="cv-sheet" id={`cv-page-${page.pageNumber}`} style={{ width: viewport.width }}>
      <figcaption>Page {page.pageNumber} of {total}</figcaption>
      <div className="cv-paper" style={{ height: viewport.height }}>
        <div ref={surface} />
        {links.map(({ id, url, ...rect }) => <a key={id} className="cv-pdf-link" href={url} target="_blank" rel="noreferrer" aria-label={url.replace(/^mailto:/, "Email ")} style={rect} />)}
        {failed && <p className="cv-page-error" role="alert">This page could not be displayed. Please use Open PDF above.</p>}
      </div>
    </figure>
  );
}

export default function CvPreview({ url }) {
  const container = useRef(null);
  const [document, setDocument] = useState(null);
  const [error, setError] = useState(false);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState("fit");

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let task;
    setError(false);
    setDocument(null);
    async function load() {
      try {
        const pdfjs = await import("pdfjs-dist");
        if (!active) return;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        task = pdfjs.getDocument({ url });
        const pdf = await task.promise;
        const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)));
        if (active) setDocument({ pages, pdfjs });
      } catch (error) {
        if (active) { console.error("CV preview failed:", error); setError(true); }
      }
    }
    load();
    return () => { active = false; task?.destroy(); };
  }, [url]);

  const baseWidth = document?.pages[0].getViewport({ scale: 1 }).width || 595;
  const fit = Math.max(0.1, Math.min(960, width) / baseWidth);
  const scale = zoom === "fit" ? fit : zoom;
  const changeZoom = (step) => setZoom(Math.max(0.4, Math.min(3, Math.round((scale + step) * 100) / 100)));

  return (
    <section className="cv-preview" aria-label="CV preview">
      <div className="cv-toolbar" aria-label="Document controls">
        <span className="cv-page-count">{document ? `${document.pages.length} pages` : "PDF preview"}</span>
        <div className="cv-zoom-controls">
          <button type="button" aria-label="Zoom out" disabled={!document || scale <= 0.4} onClick={() => changeZoom(-0.25)}><Minus size={18} aria-hidden="true" /></button>
          <output aria-live="polite" aria-label="Zoom level">{Math.round(scale * 100)}%</output>
          <button type="button" aria-label="Zoom in" disabled={!document || scale >= 3} onClick={() => changeZoom(0.25)}><Plus size={18} aria-hidden="true" /></button>
          <button type="button" className="cv-fit" aria-label="Fit width" title="Fit width" aria-pressed={zoom === "fit"} disabled={!document} onClick={() => setZoom("fit")}><ScanLine size={17} aria-hidden="true" /><span>Fit width</span></button>
        </div>
      </div>
      <div ref={container} className="cv-pages" tabIndex={0} role="region" aria-label="CV pages. Scroll to read; use zoom controls to enlarge.">
        {!document && <p className="cv-loading" role="status">{error ? "The preview could not load. You can still open or download the PDF above." : "Loading CV…"}</p>}
        {document && width > 0 && document.pages.map((page) => <PdfPage key={page.pageNumber} page={page} pdfjs={document.pdfjs} scale={scale} total={document.pages.length} />)}
      </div>
    </section>
  );
}
