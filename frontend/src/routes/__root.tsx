import { useEffect, useState } from "react";
import {
  createRootRoute,
  useRouterState,
  HeadContent,
  Link,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import {
  Building2,
  CircleHelp,
  FileSpreadsheet,
  LayoutDashboard,
  Plus,
  Tags,
} from "lucide-react";
import {
  useApi,
  type Company,
  type Account,
  type TransactionDetail,
} from "../api";
import { CompanyNavigation } from "../components/company-navigation";
import { QuickImport } from "../components/quick-import";
import {
  PendingImport,
  type PreparedImport,
} from "../components/import-preview";
import { ExcelExport } from "../components/excel-export";
import { ExportViewProvider } from "../components/export-view";
import { version } from "../../package.json";
import appIcon from "../../electron/compta.png?url";
import styleUrl from "../styles.css?url";
import glassUrl from "../glass.css?url";
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Compta · Tenue de livres" },
    ],
    links: [
      { rel: "stylesheet", href: styleUrl },
      { rel: "stylesheet", href: glassUrl },
      { rel: "icon", type: "image/png", href: appIcon },
    ],
  }),
  component: Root,
  notFoundComponent: () => (
    <div className="empty">
      <h1>Page introuvable</h1>
      <Link to="/">Revenir aux entreprises</Link>
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="error">
      Impossible d’afficher cette page :{" "}
      {error instanceof Error ? error.message : "Erreur inattendue"}
    </div>
  ),
});
function Root() {
  const [draft, setDraft] = useState<PreparedImport | null>(null);
  const companies = useApi<Company[]>("/companies");
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const directCompany = pathname.match(
    /^\/(?:companies|company-imports)\/([^/]+)/,
  )?.[1];
  const directAccount = pathname.match(/^\/(?:accounts|imports)\/([^/]+)/)?.[1];
  const transactionId = pathname.match(/^\/transactions\/([^/]+)/)?.[1];
  const transaction = useApi<TransactionDetail>(
    transactionId ? `/transactions/${transactionId}` : null,
  );
  const accountId = directAccount || transaction.data?.account_id;
  const account = useApi<Account>(accountId ? `/accounts/${accountId}` : null);
  const selectedCompany = directCompany || account.data?.company_id;

  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        <ExportViewProvider>
          <div className="app" inert={!hydrated} aria-busy={!hydrated}>
            <aside className="sidebar">
              <Link className="brand" to="/">
                <img className="brand-icon" src={appIcon} alt="" />
                Compta<span className="brand-dot">.</span>
              </Link>
              <div className="workspace-label">ESPACE DE TRAVAIL</div>
              <Link
                to="/"
                className="nav-item"
                activeOptions={{ exact: true }}
                activeProps={{ className: "nav-item active" }}
              >
                <LayoutDashboard size={18} />
                Mes entreprises
              </Link>
              <Link
                to="/categories"
                className="nav-item"
                activeProps={{ className: "nav-item active" }}
              >
                <Tags size={18} />
                Catégories et règles
              </Link>
              <Link
                to="/excel-templates"
                className="nav-item"
                activeProps={{ className: "nav-item active" }}
              >
                <FileSpreadsheet size={18} />
                Modèles Excel
              </Link>
              <Link
                to="/help"
                className="nav-item"
                activeProps={{ className: "nav-item active" }}
              >
                <CircleHelp size={18} />
                Aide et guide
              </Link>
              <div className="nav-section">
                <span>ENTREPRISES</span>
                <Link to="/" aria-label="Ajouter une entreprise">
                  <Plus size={16} />
                </Link>
              </div>
              <nav aria-label="Entreprises">
                {companies.data?.map((c) => (
                  <CompanyNavigation
                    key={c.id}
                    company={c}
                    selected={c.id === selectedCompany}
                    activeAccountId={accountId}
                  />
                ))}
              </nav>
              <div className="sidebar-bottom">
                <div className="local-status">
                  <span />
                  Stockage local
                </div>
                <small className="app-version">v{version}</small>
              </div>
            </aside>
            <div className="main-wrap">
              <header className="topbar">
                <span>Finances d’entreprise</span>
                <div className="actions">
                  <QuickImport companies={companies} onReady={setDraft} />
                  <ExcelExport
                    companyId={selectedCompany}
                    accountId={accountId}
                    path={pathname}
                    transactionMonth={transaction.data?.date.slice(0, 7)}
                    contextLoading={Boolean(transactionId && !transaction.data)}
                  />
                </div>
              </header>
              <main>
                <PendingImport.Provider value={{ draft, setDraft }}>
                  <Outlet />
                </PendingImport.Provider>
              </main>
              <footer>
                Compta · Les totaux reflètent les transactions importées, hors
                transferts.
              </footer>
            </div>
          </div>
        </ExportViewProvider>
        <Scripts />
      </body>
    </html>
  );
}
