import { Link } from "@tanstack/react-router";
import { Building2, CreditCard, Landmark } from "lucide-react";
import { useApi, type Account, type Company } from "../api";
export function CompanyNavigation({
  company,
  selected,
  activeAccountId,
}: {
  company: Company;
  selected: boolean;
  activeAccountId?: string;
}) {
  const accounts = useApi<Account[]>(
    selected ? `/companies/${company.id}/accounts` : null,
  );
  return (
    <div className="company-navigation">
      <Link
        to="/companies/$companyId"
        params={{ companyId: company.id }}
        className={`nav-item ${selected ? "active" : ""}`}
      >
        <Building2 size={17} />
        <span>{company.name}</span>
      </Link>
      {selected && (
        <div
          className="account-subnav"
          aria-label={`Comptes de ${company.name}`}
        >
          {accounts.data?.map((account) => {
            const Icon = account.kind === "credit_card" ? CreditCard : Landmark;
            return (
              <Link
                key={account.id}
                to="/accounts/$accountId"
                params={{ accountId: account.id }}
                className={`account-subitem ${activeAccountId === account.id ? "active" : ""}`}
              >
                <Icon size={14} />
                <span title={account.name}>
                  {account.name}
                  {account.archived ? " · Archivé" : ""}
                </span>
              </Link>
            );
          })}
          {accounts.data?.length === 0 && (
            <span className="subnav-empty">Aucun compte</span>
          )}
          {accounts.error && (
            <span className="subnav-empty">Comptes indisponibles</span>
          )}
        </div>
      )}
    </div>
  );
}
