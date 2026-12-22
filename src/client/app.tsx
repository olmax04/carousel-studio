import { EditorContext } from "./context";
import { useCanvasState } from "./hooks/use-canvas";
import { useDesigns } from "./hooks/use-designs";
import { useBrandKits } from "./hooks/use-brand-kits";
import { editorOfferId, previewVidoroId } from "./lib/routes";
import { useRouter } from "./hooks/use-router";
import { Editor } from "./components/editor";
import { Home } from "./components/home";
import { OffersList } from "./components/offers-list";
import { OfferWizard } from "./components/wizard/offer-wizard";
import { useFonts } from "./fonts";
import { DragPreviews } from "./lib/drag-previews";
import { useEffect, useMemo, useRef } from "preact/hooks";

export function App() {
  const { navigate, route, designId, search } = useRouter();
  const saveSchedulerRef = useRef<(immediate?: boolean) => void>(() => {});
  const dragPreviews = useMemo(() => new DragPreviews(() => {}), [designId]);
  useEffect(() => () => dragPreviews.dispose(), [dragPreviews]);
  const canvasState = useCanvasState(immediate => saveSchedulerRef.current(immediate));
  const designState = useDesigns(canvasState.getCanvasJSONForPage, canvasState.getCanvasSize, canvasState.applyRemoteMove);
  saveSchedulerRef.current = designState.scheduleSave;
  const openDocument = designId && designState.loadedDesignId === designId ? designId : null;
  useEffect(() => {
    if (!openDocument) return;
    const interval = setInterval(() => {if (!document.hidden) designState.refresh();}, 60000);
    return () => clearInterval(interval);
  }, [openDocument, designState.refresh]);
  // Coming back to the gallery: designs may have been added meanwhile (carousels are designs).
  const shownRoute = useRef(route.name);
  useEffect(() => {
    if (route.name === "home" && shownRoute.current !== "home") void designState.reloadDesigns();
    shownRoute.current = route.name;
  }, [route.name]);
  const brandState = useBrandKits();
  const fontState = useFonts();

  // Load design from URL on initial load and when designId changes
  useEffect(() => {
    if (designId && !designState.loading && designState.loadedDesignId !== designId) {
      designState.loadDesign(designId);
    }
  }, [designId, designState.loading, designState.loadedDesignId]);

  // Adopt a design's own frame when it is opened. Keyed on the design id, not
  // the object: saving replaces activeDesign, and re-running then would snap
  // the canvas back to the stored size mid-edit, undoing a resize.
  const framedDesignIdRef = useRef<string | null>(null);
  useEffect(() => {
    const design = designState.activeDesign;
    if (!design || framedDesignIdRef.current === design.id) return;
    framedDesignIdRef.current = design.id;
    if (design.width && design.height) {
      canvasState.setCanvasSize(design.width, design.height, { reflow: false });
    }
  }, [designState.activeDesign]);

  // Auto-activate first page when pages load and canvases are registered
  useEffect(() => {
    if (designState.pages.length > 0 && !canvasState.activeCanvasId) {
      canvasState.setActiveCanvas(designState.pages[0].id);
    }
  }, [designState.pages, canvasState.activeCanvasId]);

  if (fontState.fontsError) {
    return <div class="flex flex-col items-center justify-center gap-3 h-full" role="alert">
      <p>{fontState.fontsError}</p>
      <button class="btn btn-secondary" onClick={() => window.location.reload()}>Reload</button>
    </div>;
  }

  if (route.name === "offers") return <OffersList navigate={navigate} />;
  if (route.name === "offer-new" || route.name === "offer") {
    const offerId = route.name === "offer" ? route.id : null;
    const sourceId = offerId ? null : previewVidoroId(search);
    return (
      <OfferWizard key={offerId ?? sourceId ?? "new"} offerId={offerId} step={route.name === "offer" ? route.step : null}
        search={search} sourceId={sourceId} navigate={navigate} />
    );
  }

  // Fabric measures text during construction. Load fonts before mounting any canvas.
  if (designState.loading || fontState.fontsLoading) {
    return (
      <div class="flex items-center justify-center h-full bg-background">
        <p class="text-body-sm text-muted">Loading…</p>
      </div>
    );
  }

  // Home / gallery view
  if (!designId) {
    return (
      <Home
        designs={designState.designs}
        templates={designState.templates}
        navigate={navigate}
        createDesign={designState.createDesign}
        deleteDesign={designState.deleteDesign}
        renameDesign={designState.renameDesign}
        createFromTemplate={designState.createFromTemplate}
      />
    );
  }

  // Editor view
  const contextValue = {
    dragPreviews,
    ...canvasState,
    ...designState,
    ...brandState,
    ...fontState,
    // activeCanvasId is the source of truth for which page is active
    activePageId: canvasState.activeCanvasId ?? designState.activePageId,
    navigate,
  };

  return (
    <EditorContext.Provider value={contextValue}>
      <Editor returnOffer={editorOfferId(search)} />
    </EditorContext.Provider>
  );
}
