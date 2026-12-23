"use client";

import React, { useEffect, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Download, FileText, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Drawer,
  DrawerContent,
  DrawerSection,
} from "@/components/ui/drawer";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { daysUntil, cn } from "@/lib/utils";
import { useFormatters } from "@/hooks/useFormatters";
import CountdownTimer from "@/components/ui/CountdownTimer";
import { PrintLayout } from "@/components/ui/print-layout";
import { RepaymentTimeline } from "@/components/invoice/RepaymentTimeline";
import type { InvoicePosition, InvestorPosition, Invoice } from "@/types";
import { getMaskedDebtorName } from "@/lib/debtorPrivacy";

type PositionLike = InvoicePosition | InvestorPosition;

interface PositionDetailDrawerProps {
  position: PositionLike | null;
  invoice: Invoice | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading?: boolean;
}

interface ReportSection {
  title: string;
  rows: [field: string, value: string][];
}

/**
 * Printable position report. Portaled into <body> and only visible in print,
 * where PrintLayout hides everything else on the page.
 */
function PositionReport({ sections }: { sections: ReportSection[] }) {
  return createPortal(
    <div data-print-standalone className="hidden print:block">
      <PrintLayout title="Position Details Report">
        {sections.map((section) => (
          <section key={section.title} className="mb-6">
            <h2 className="mb-2 text-sm font-bold">{section.title}</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col" className="text-start">Field</th>
                  <th scope="col" className="text-start">Value</th>
                </tr>
              </thead>
              <tbody>
                {section.rows.map(([field, value]) => (
                  <tr key={field}>
                    <td>{field}</td>
                    <td>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </PrintLayout>
    </div>,
    document.body,
  );
}

/**
 * PositionDetailDrawer shows full position details including yield accrual timeline.
 */
export function PositionDetailDrawer({
  position,
  invoice,
  open,
  onOpenChange,
  loading = false,
}: PositionDetailDrawerProps) {
  const t = useTranslations("investorDashboard.positionReport");
  const { formatCurrency, formatDate, formatPercentage } = useFormatters();
  const [printing, setPrinting] = useState(false);
  const invoiceNumber = invoice?.metadata.invoiceNumber;

  // While the report is mounted, name the PDF after the position. `afterprint`
  // unmounts it, because print() does not block in every browser.
  useEffect(() => {
    if (!printing) return;
    const pageTitle = document.title;
    document.title = `Position Details - ${invoiceNumber ?? ""}`;
    const finish = () => setPrinting(false);
    window.addEventListener("afterprint", finish);
    return () => {
      window.removeEventListener("afterprint", finish);
      document.title = pageTitle;
    };
  }, [printing, invoiceNumber]);

  useEffect(() => {
    if (!open) setPrinting(false);
  }, [open]);

  const handleExportPDF = () => {
    // Mount the report (and PrintLayout's stylesheet) before the dialog opens.
    flushSync(() => setPrinting(true));
    try {
      window.print();
    } catch {
      setPrinting(false);
      toast.error(t("printFailed"));
    }
  };

  const exportButton = (
    <div className="space-y-2 pt-2">
      <Button
        onClick={handleExportPDF}
        variant="outline"
        className="w-full"
        disabled={!position || !invoice}
      >
        <Download className="w-4 h-4 mr-2" aria-hidden="true" />
        {t("exportPdf")}
      </Button>
    </div>
  );

  if (!position || !invoice) {
    return (
      <Drawer
        open={open && loading}
        onOpenChange={onOpenChange}
        title="Position Details"
        size="lg"
      >
        <DrawerContent>
          <div
            className="space-y-4"
            role="status"
            aria-label={t("loadingLabel")}
            aria-busy="true"
          >
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            {exportButton}
          </div>
        </DrawerContent>
      </Drawer>
    );
  }

  const daysRemaining = daysUntil(invoice.terms.repaymentDate);
  const roi = position.investedAmount > 0 
    ? ((position.expectedReturn / position.investedAmount) * 100)
    : 0;
  const roiStr = formatPercentage(roi, 2);
  const debtorName = getMaskedDebtorName(invoice, true);

  const report: ReportSection[] = [
    {
      title: "Invoice Information",
      rows: [
        ["Invoice Number", invoice.metadata.invoiceNumber],
        ["Debtor", debtorName],
        ["Invoice Amount", formatCurrency(invoice.metadata.amount, invoice.metadata.currency)],
      ],
    },
    {
      title: "Position Details",
      rows: [
        ["Invested Amount", formatCurrency(position.investedAmount, invoice.metadata.currency)],
        ["Expected Return", formatCurrency(position.expectedReturn, invoice.metadata.currency)],
        ["ROI", roiStr],
        ["Status", position.status],
      ],
    },
  ];

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="Position Details"
      size="lg"
    >
      <DrawerContent>
        {/* Key Metrics */}
        <DrawerSection title="Investment Summary" description="Your position details">
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("investedAmount")}
              </dt>
              <dd className="mt-1 text-lg font-bold text-foreground">
                {formatCurrency(position.investedAmount, invoice.metadata.currency)}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("expectedReturn")}
              </dt>
              <dd className="mt-1 text-lg font-bold text-emerald-400">
                {formatCurrency(position.expectedReturn, invoice.metadata.currency)}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("roi")}
              </dt>
              <dd className="mt-1 text-lg font-bold text-primary">
                {roiStr}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("status")}
              </dt>
              <dd className="mt-1">
                <Badge
                  variant={
                    position.status === "active"
                      ? "info"
                      : position.status === "repaid"
                      ? "success"
                      : "danger"
                  }
                >
                  {position.status}
                </Badge>
              </dd>
            </div>
          </dl>
        </DrawerSection>

        {/* Dates */}
        <DrawerSection title="Key Dates" description="Investment and maturity timeline">
          <dl className="space-y-3">
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("investmentDate")}
              </dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {formatDate(position.investedAt)}
              </dd>
            </div>
            <div className="rounded-lg border border-border p-3 bg-muted/30">
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("maturityDate")}
              </dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {formatDate(invoice.terms.repaymentDate)}
              </dd>
              {daysRemaining > 0 && (
                <p className="mt-1 text-xs text-amber-400">
                  {daysRemaining} day{daysRemaining !== 1 ? "s" : ""} remaining
                </p>
              )}
            </div>
          </dl>
        </DrawerSection>

        {/* Repayment Timeline */}
        <DrawerSection
          title="Repayment Timeline"
          description="Lifecycle progress from funding to repayment"
        >
          <RepaymentTimeline
            fundedAt={position.investedAt}
            maturityDate={invoice.terms.repaymentDate}
            isRepaid={position.status === "repaid"}
            repaidAt={position.status === "repaid" ? invoice.updatedAt : undefined}
            yieldReceived={
              position.status === "repaid" && position.yieldEarned > 0
                ? formatCurrency(position.yieldEarned, invoice.metadata.currency)
                : undefined
            }
          />
        </DrawerSection>

        {/* Related Invoice */}
        <DrawerSection title="Related Invoice" description="View the original invoice">
          <Link href={`/marketplace/${invoice.id}`}>
            <Button variant="outline" className="w-full justify-start" asChild>
              <a>
                <FileText className="w-4 h-4 mr-2" />
                {invoice.metadata.invoiceNumber}
              </a>
            </Button>
          </Link>
          <dl className="mt-3 rounded-lg border border-border p-3 bg-muted/30 space-y-2">
            <div className="flex justify-between text-sm">
              <dt className="text-muted-foreground">{t("debtor")}</dt>
              <dd className="font-medium">{debtorName}</dd>
            </div>
            <div className="flex justify-between text-sm">
              <dt className="text-muted-foreground">{t("amount")}</dt>
              <dd className="font-medium">
                {formatCurrency(invoice.metadata.amount, invoice.metadata.currency)}
              </dd>
            </div>
            <div className="flex justify-between text-sm">
              <dt className="text-muted-foreground">{t("apr")}</dt>
              <dd className="font-medium text-primary">{formatPercentage(invoice.terms.apr, 2)}</dd>
            </div>
          </dl>
        </DrawerSection>

        {/* Yield Earned */}
        {position.yieldEarned > 0 && (
          <DrawerSection title="Yield Information" description="Current yield status">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3">
              <div className="flex items-start gap-2">
                <TrendingUp className="w-5 h-5 text-emerald-400 mt-0.5" aria-hidden="true" />
                <dl>
                  <dt className="font-semibold text-emerald-400">{t("yieldEarned")}</dt>
                  <dd className="text-sm text-emerald-300 mt-0.5">
                    {formatCurrency(position.yieldEarned, invoice.metadata.currency)}
                  </dd>
                </dl>
              </div>
            </div>
          </DrawerSection>
        )}

        {/* Action Buttons */}
        {exportButton}
        {printing && <PositionReport sections={report} />}
      </DrawerContent>
    </Drawer>
  );
}
