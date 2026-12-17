import { Link } from "@tanstack/react-router";
import { Building2, CreditCard, Landmark } from "lucide-react";
import { useApi, type Account, type Company } from "../api";
import { companyIcons, defaultCompanyIcon } from "./company-icons";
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
  const CompanyIcon =
    companyIcons[company.icon as keyof typeof companyIcons] ||
    companyIcons[defaultCompanyIcon];
  return (
    <div className="company-navigation">
      <Link
        to="/companies/$companyId"
        params={{ companyId: company.id }}
        className={`nav-item ${selected ? "active" : ""}`}
      >
        <CompanyIcon size={17} />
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
                <span title={account.name}>{account.name}</span>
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
