"use client";
import UiNode from "@/lib/i18n/UiNode";
import { useTranslation } from '@/lib/i18n';
import Link from "@/lib/i18n/UiLink";
import DentayaIcon from "@/app/DentayaIcon";
import "./document-status.css";
export default function NotFound() {
    const { t: uiText } = useTranslation();
    return <UiNode as="main" className="desktop-document-status">
      <UiNode as="section" aria-labelledby="route-missing-title">
        <UiNode as="header"><UiNode as="h1" id="route-missing-title">Bu sayfa bulunamadı</UiNode></UiNode>
        <UiNode as="div" className="desktop-document-status-copy">
          <DentayaIcon name="case" size={24}/>
          <UiNode as="p">Bağlantı eski olabilir veya bu çalışma alanı hesabın için mevcut olmayabilir.</UiNode>
        </UiNode>
        <UiNode as="footer"><Link href="/" data-primary="true">{uiText("Ana Sayfa")}</Link></UiNode>
      </UiNode>
    </UiNode>;
}
