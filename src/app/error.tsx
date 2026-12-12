"use client";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import { useEffect } from "react";
import Link from "@/lib/i18n/UiLink";
import { devError } from "@/lib/dev-log";
import { reportOperationalEvent } from "@/lib/operational-telemetry";
import DentayaIcon from "@/app/DentayaIcon";
import "./document-status.css";
import { professionalShellText } from '@/lib/i18n/professional-shell';
export default function GlobalError({ error, reset }: {
    error: Error & {
        digest?: string;
    };
    reset: () => void;
}) {
    const { t: uiText, locale } = useTranslation();
    const copy = professionalShellText(locale);
    useEffect(() => {
        devError("DentAYA route error", error);
        void reportOperationalEvent({
            eventType: "route_error",
            severity: "critical",
            source: "route",
            message: error.message || "Route render error",
            errorCode: error.digest ?? null,
            route: typeof window !== "undefined" ? window.location.pathname : null,
            details: { digest: error.digest ?? null },
        });
    }, [error]);
    return <UiNode as="main" className="desktop-document-status">
      <UiNode as="section" aria-labelledby="route-error-title">
        <UiNode as="header"><UiNode as="h1" id="route-error-title">Bu ekran tamamlanamadı</UiNode></UiNode>
        <UiNode as="div" className="desktop-document-status-copy">
          <DentayaIcon name="notification" size={24}/>
          <UiNode as="div"><UiNode as="p" translateChildren={false}>{copy.failed}</UiNode>
            {error.digest && <UiNode as="p" translateChildren={false}>{copy.supportReference}: <UiNode as="code">{error.digest}</UiNode></UiNode>}
          </UiNode>
        </UiNode>
        <UiNode as="footer">
          <UiNode as="button" type="button" data-primary="true" onClick={reset}>{uiText("Tekrar Dene")}</UiNode>
          <Link href="/">{uiText("Ana Sayfa")}</Link>
        </UiNode>
      </UiNode>
    </UiNode>;
}
