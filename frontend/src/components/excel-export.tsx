import { useState } from "react";
import { Download } from "lucide-react";
import { useExportView, type ExportView } from "./export-view";
import { ExportDialog, type ExportDefaults } from "./excel-export-dialog";

export function ExcelExport({
  companyId,
  accountId,
  path,
  transactionMonth,
  contextLoading = false,
}: {
  companyId?: string;
  accountId?: string;
  path: string;
  transactionMonth?: string;
  contextLoading?: boolean;
}) {
  const { view } = useExportView();
  const [initial, setInitial] = useState<ExportDefaults | null>(null);
  function open() {
    const period: ExportView =
      view?.path === path
        ? view
        : {
            path,
            mode: transactionMonth ? "month" : "all",
            month: transactionMonth,
          };
    setInitial({ ...period, companyId, accountId });
  }
  return (
    <>
      <button
        type="button"
        className="button secondary compact"
        disabled={contextLoading || Boolean(accountId && !companyId)}
        onClick={open}
      >
        <Download size={15} /> Exporter Excel
      </button>
      {initial && (
        <ExportDialog initial={initial} onClose={() => setInitial(null)} />
      )}
    </>
  );
}
