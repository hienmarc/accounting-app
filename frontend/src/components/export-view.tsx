import {
  createContext,
  useContext,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

export type ExportPeriodMode = "all" | "month" | "range" | "year";
export type ExportView = {
  path: string;
  mode: ExportPeriodMode;
  month?: string;
  start?: string;
  end?: string;
};
const ExportViewContext = createContext<{
  view: ExportView | null;
  setView: Dispatch<SetStateAction<ExportView | null>>;
} | null>(null);

export function ExportViewProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<ExportView | null>(null);
  return (
    <ExportViewContext.Provider value={{ view, setView }}>
      {children}
    </ExportViewContext.Provider>
  );
}
export function useExportView() {
  const context = useContext(ExportViewContext);
  if (!context) throw new Error("ExportViewProvider manquant");
  return context;
}
// Publish the applied filters rather than an unfinished date-range edit.
export function useExportViewDefaults({
  path,
  mode,
  month,
  start,
  end,
}: ExportView) {
  const { setView } = useExportView();
  useEffect(() => {
    setView({ path, mode, month, start, end });
    return () => setView(null);
  }, [setView, path, mode, month, start, end]);
}
