import { useState } from "react";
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
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 32 32">
          <rect x="10" y="2" width="22" height="28" rx="2" fill="#185c37" />
          <path fill="#21a366" d="M10 4q0-2 2-2h9v7H10zM21 9h11v7H21z" />
          <path fill="#33c481" d="M21 2h9q2 0 2 2v5H21z" />
          <path fill="#107c41" d="M10 9h11v7H10zM21 16h11v7H21z" />
          <rect y="7" width="18" height="18" rx="2" fill="#107c41" />
          <path
            fill="white"
            d="M4 11h3l2 3.6 2-3.6h3l-3.3 5 3.3 5h-3l-2-3.6L7 21H4l3.3-5z"
          />
        </svg>{" "}
        Exporter Excel
      </button>
      {initial && (
        <ExportDialog initial={initial} onClose={() => setInitial(null)} />
      )}
    </>
  );
}
