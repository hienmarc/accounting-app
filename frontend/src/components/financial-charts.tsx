import { useMemo } from "react";
import { barX, defineChart, lineY } from "@tanstack/charts";
import { Chart } from "@tanstack/charts/react";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scalePoint } from "@tanstack/charts/scales/point";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { money, type DashboardCharts } from "../api";

const INCOME = "#216b50",
  EXPENSE = "#c58a53";
const emptyData: DashboardCharts = {
  granularity: "month",
  timeline: [],
  categories: [],
};
function tickDate(value: string, granularity: "day" | "month") {
  return new Date(`${value}T12:00:00`).toLocaleDateString(
    "fr-CA",
    granularity === "day"
      ? { day: "numeric", month: "short" }
      : { month: "short", year: "2-digit" },
  );
}
export function FinancialCharts({
  data = emptyData,
  currency,
  periodLabel,
}: {
  data?: DashboardCharts;
  currency: string;
  periodLabel: string;
}) {
  const rows = useMemo(
    () =>
      data.timeline.flatMap((t) => [
        { date: t.date, amount_cents: t.income_cents, series: "Revenus" },
        { date: t.date, amount_cents: t.expense_cents, series: "Dépenses" },
      ]),
    [data.timeline],
  );
  const categories = useMemo(() => {
    const top = data.categories.slice(0, 7);
    if (data.categories.length <= 7) return top;
    return [
      ...top,
      {
        category: "Autres catégories",
        amount_cents: data.categories
          .slice(7)
          .reduce((sum, t) => sum + t.amount_cents, 0),
      },
    ];
  }, [data.categories]);
  const compactMoney = useMemo(
    () =>
      new Intl.NumberFormat("fr-CA", {
        style: "currency",
        currency,
        notation: "compact",
        maximumFractionDigits: 1,
      }),
    [currency],
  );
  const evolution = useMemo(
    () =>
      defineChart({
        marks: [
          lineY(rows, {
            x: "date",
            y: "amount_cents",
            color: "series",
            points: true,
            strokeWidth: 2.5,
          }),
        ],
        scales: {
          x: {
            scale: () => scalePoint<string>().padding(0.2),
            axis: {
              ticks: {
                count: 6,
                format: (value) => tickDate(value, data.granularity),
              },
              label: "",
            },
          },
          y: {
            scale: () =>
              scaleLinear().domain([
                0,
                Math.max(100, ...rows.map((t) => t.amount_cents)),
              ]),
            nice: true,
            grid: true,
            axis: {
              ticks: {
                count: 4,
                format: (value) => compactMoney.format(value / 100),
              },
              label: "",
            },
          },
        },
        theme: { palette: [INCOME, EXPENSE] },
        focus: "group-x",
        tooltip: {
          use: tooltip,
          items: [
            {
              channel: "x",
              text: (point) => tickDate(point.datum.date, data.granularity),
            },
            { channel: "y", text: (point) => money(point.yValue, currency) },
            "group",
          ],
        },
      }),
    [rows, data.granularity, currency, compactMoney],
  );
  const distribution = useMemo(
    () =>
      defineChart({
        marks: [
          barX(categories, {
            x: "amount_cents",
            y: "category",
            fill: INCOME,
            radius: 4,
            maxThickness: 23,
          }),
        ],
        scales: {
          x: {
            scale: () =>
              scaleLinear().domain([
                0,
                Math.max(100, ...categories.map((t) => t.amount_cents)),
              ]),
            nice: true,
            grid: true,
            axis: {
              ticks: {
                count: 4,
                format: (value) => compactMoney.format(value / 100),
              },
              label: "",
            },
          },
          y: {
            scale: () => scaleBand<string>().padding(0.35),
            axis: {
              ticks: {
                format: (value) =>
                  value.length > 22 ? `${value.slice(0, 21)}…` : value,
              },
              label: "",
            },
          },
        },
        tooltip: {
          use: tooltip,
          items: [
            {
              channel: "y",
              label: "Catégorie",
              text: (point) => point.datum.category,
            },
            {
              channel: "x",
              label: "Dépenses",
              text: (point) => money(point.xValue, currency),
            },
          ],
        },
      }),
    [categories, currency, compactMoney],
  );
  const hasAmounts = rows.some((t) => t.amount_cents > 0);
  return (
    <div className="financial-charts">
      <section
        className="panel chart-card"
        aria-label="Évolution des revenus et dépenses"
      >
        <div className="chart-heading">
          <div>
            <h2>Revenus et dépenses</h2>
            <p>
              {data.granularity === "day"
                ? "Évolution quotidienne"
                : "Évolution mensuelle"}{" "}
              · {periodLabel}
            </p>
          </div>
        </div>
        <div className="chart-legend">
          <span>
            <i style={{ background: INCOME }} />
            Revenus
          </span>
          <span>
            <i style={{ background: EXPENSE }} />
            Dépenses
          </span>
        </div>
        {hasAmounts ? (
          <Chart
            definition={evolution}
            height={280}
            initialWidth={560}
            ariaLabel="Graphique des revenus et dépenses de la période"
          />
        ) : (
          <div className="chart-empty">
            Aucun revenu ni dépense sur cette période.
          </div>
        )}
        <details className="chart-data">
          <summary>Voir les montants de l’évolution</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Période</th>
                  <th className="number">Revenus</th>
                  <th className="number">Dépenses</th>
                </tr>
              </thead>
              <tbody>
                {data.timeline.map((t) => (
                  <tr key={t.date}>
                    <td>{tickDate(t.date, data.granularity)}</td>
                    <td className="number">
                      {money(t.income_cents, currency)}
                    </td>
                    <td className="number">
                      {money(t.expense_cents, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <section
        className="panel chart-card"
        aria-label="Répartition des dépenses par catégorie"
      >
        <div className="chart-heading">
          <div>
            <h2>Dépenses par catégorie</h2>
            <p>
              {data.categories.length > 7
                ? "Les 7 principales catégories et les autres regroupées"
                : "Répartition sur la période sélectionnée"}
            </p>
          </div>
        </div>
        {categories.length ? (
          <Chart
            definition={distribution}
            height={310}
            initialWidth={440}
            ariaLabel="Graphique des dépenses par catégorie"
          />
        ) : (
          <div className="chart-empty">Aucune dépense sur cette période.</div>
        )}
        <details className="chart-data">
          <summary>Voir les montants par catégorie</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Catégorie</th>
                  <th className="number">Dépenses</th>
                </tr>
              </thead>
              <tbody>
                {data.categories.map((t) => (
                  <tr key={t.category}>
                    <td>{t.category}</td>
                    <td className="number">
                      {money(t.amount_cents, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <p className="charts-note">
        Montants issus des transactions importées, hors transferts. Les périodes
        intermédiaires sans mouvement importé sont affichées à zéro.
      </p>
    </div>
  );
}
