"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Captcha Cloudflare Turnstile cho form công khai + đăng nhập CMS (chống spam / dò mật khẩu).
 * - Chế độ "interaction-only": khách thật thường KHÔNG thấy gì. Lúc đó khối nằm ngoài dòng chảy bố cục
 *   (không chiếm chỗ, không đẩy lưới form). Chỉ khi Cloudflare cần khách bấm xác minh mới hiện ô,
 *   căn giữa ngay trên nút gửi.
 * - Token nằm trong ô ẩn `cf-turnstile-response` của form. Khi gửi, gọi `waitForCaptcha(form)` để chờ token
 *   (khách bấm gửi sớm hơn lúc Cloudflare kiểm tra xong vẫn gửi được, không báo lỗi oan).
 * Chưa đặt NEXT_PUBLIC_TURNSTILE_SITE_KEY → không hiện gì, form gửi như thường (máy dev).
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let loading = null;
let scriptFailed = false;
function loadScript() {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  return (loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.defer = true;
    s.onload = resolve;
    s.onerror = () => {
      scriptFailed = true; // bị chặn (trình chặn quảng cáo, mạng) → không chờ token vô ích
      loading = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  }));
}

const widgetLang = (l) => (l.startsWith("zh") ? "zh-cn" : l.slice(0, 2));

export default function Captcha({ lang, className }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!SITE_KEY || !ref.current) return;
    let id;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        id = window.turnstile.render(ref.current, {
          sitekey: SITE_KEY,
          appearance: "interaction-only",
          size: "flexible",
          theme: "light",
          "refresh-expired": "auto",
          language: widgetLang(lang || document.documentElement.lang || "en"),
          // Cloudflare cần khách bấm → hiện ô; giữ nguyên sau khi xong để bố cục không nhảy lại
          "before-interactive-callback": () => setShown(true),
          "error-callback": () => {
            ref.current?.setAttribute("data-failed", "1");
            setShown(true); // để khách thấy nút "thử lại" của Cloudflare
          },
          callback: () => ref.current?.removeAttribute("data-failed"),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (id !== undefined) window.turnstile?.remove(id);
    };
  }, [lang]);

  if (!SITE_KEY) return null;
  return (
    <div
      aria-hidden={!shown}
      className={
        shown
          ? cn("flex justify-center", className)
          : "pointer-events-none absolute top-0 left-0 h-px w-px overflow-hidden opacity-0"
      }
    >
      <div ref={ref} className="cf-captcha w-full max-w-[400px]" />
    </div>
  );
}

const tokenIn = (formEl) =>
  formEl?.querySelector?.('.cf-captcha [name="cf-turnstile-response"]')?.value || "";

/**
 * Chờ token captcha của form (tối đa `timeout` ms; khách đang bấm xác minh thì chờ thêm).
 * Không bật captcha / script bị chặn / Cloudflare báo lỗi → trả "" ngay để máy chủ báo câu dễ hiểu.
 */
export async function waitForCaptcha(formEl, timeout = 45_000) {
  if (!SITE_KEY || typeof window === "undefined") return "";
  const box = formEl?.querySelector?.(".cf-captcha");
  if (!box) return "";
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const token = tokenIn(formEl);
    if (token) return token;
    if (scriptFailed || box.hasAttribute("data-failed")) return "";
    await new Promise((r) => setTimeout(r, 150));
  }
  return "";
}

/** Đặt lại captcha sau mỗi lần gửi (token chỉ dùng được 1 lần) */
export function resetCaptcha(formEl) {
  const el = formEl?.querySelector?.(".cf-captcha");
  if (el && window.turnstile) {
    el.removeAttribute("data-failed");
    window.turnstile.reset(el);
  }
}
