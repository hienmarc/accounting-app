import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useApi, type Account } from "../api";
import { ErrorBox, Loading } from "../components/ui";
export const Route = createFileRoute("/imports/$accountId")({
  component: LegacyImportRedirect,
});
function LegacyImportRedirect() {
  const { accountId } = Route.useParams(),
    account = useApi<Account>(`/accounts/${accountId}`),
    navigate = useNavigate();
  useEffect(() => {
    if (account.data)
      void navigate({
        to: "/company-imports/$companyId",
        params: { companyId: account.data.company_id },
        search: { kind: account.data.kind, accountId: account.data.id },
        replace: true,
      });
  }, [account.data, navigate]);
  return account.error ? <ErrorBox message={account.error} /> : <Loading />;
}
