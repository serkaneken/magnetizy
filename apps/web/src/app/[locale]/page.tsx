import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getShowcase } from "@/lib/showcase";

type Item = { title: string; text: string };
type Faq = { q: string; a: string };

const container = "mx-auto w-full max-w-6xl px-4 sm:px-6";

export default function LandingPage() {
  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main className="flex-1">
        <Hero />
        <Problem />
        <Sales />
        <Established />
        <Suspense fallback={<div className="h-24" />}>
          <Stats />
        </Suspense>
        <How />
        <Features />
        <Suspense fallback={<div className="h-96" />}>
          <Sectors />
        </Suspense>
        <Trial />
        <FaqSection />
        <Contact />
      </main>
      <Footer />
    </div>
  );
}

async function Header() {
  const t = await getTranslations("Landing.nav");
  const tc = await getTranslations("Common");
  return (
    <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
      <div className={`${container} flex h-14 items-center justify-between gap-4`}>
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <span className="grid size-7 place-items-center rounded-lg bg-brand text-sm text-brand-foreground">
            ✦
          </span>
          {tc("appName")}
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/#how" className="hover:text-foreground">
            {t("how")}
          </Link>
          <Link href="/#sales" className="hover:text-foreground">
            {t("sales")}
          </Link>
          <Link href="/#features" className="hover:text-foreground">
            {t("features")}
          </Link>
          <Link href="/#sectors" className="hover:text-foreground">
            {t("sectors")}
          </Link>
          <Link href="/#faq" className="hover:text-foreground">
            {t("faq")}
          </Link>
          <Link href="/#contact" className="hover:text-foreground">
            {t("contact")}
          </Link>
        </nav>
        <div className="flex items-center gap-3">
          <LocaleSwitcher />
          <Link
            href="/sign-in"
            className="hidden text-sm text-muted-foreground hover:text-foreground sm:inline"
          >
            {t("signIn")}
          </Link>
          <Link href="/sign-up" className={buttonVariants({ size: "sm" })}>
            {t("cta")}
          </Link>
        </div>
      </div>
    </header>
  );
}

async function Hero() {
  const t = await getTranslations("Landing.hero");
  return (
    <section className="relative overflow-hidden">
      {/* Soft brand glow behind the hero */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 mx-auto h-[28rem] max-w-4xl rounded-full bg-brand/15 blur-3xl"
      />
      <div className={`${container} grid items-center gap-12 py-16 sm:py-24 lg:grid-cols-[1.1fr_1fr]`}>
        <div className="grid gap-6">
          <span className="w-fit rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-brand">
            {t("badge")}
          </span>
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
            {t("title")}
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">{t("subtitle")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/sign-up"
              className={buttonVariants({ size: "lg", className: "h-11 px-5 text-base" })}
            >
              {t("cta")}
            </Link>
            <Link
              href="/#how"
              className={buttonVariants({ size: "lg", variant: "outline", className: "h-11 px-5 text-base" })}
            >
              {t("secondary")}
            </Link>
          </div>
          <p className="text-sm text-muted-foreground">{t("note")}</p>
        </div>
        <ChatDemo />
      </div>
    </section>
  );
}

/** Illustrative conversation; labelled as an example in the UI. */
async function ChatDemo() {
  const t = await getTranslations("Landing.demo");
  const bubble = "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm";
  return (
    <figure className="relative mx-auto w-full max-w-md">
      <div className="rounded-3xl bg-card p-4 pb-14 shadow-xl ring-1 ring-foreground/10">
        <figcaption className="mb-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>{t("label")}</span>
          <span>🌙 {t("time")}</span>
        </figcaption>
        <div className="grid gap-2">
          <p className={`${bubble} justify-self-end bg-muted`}>{t("customer1")}</p>
          <p className={`${bubble} bg-brand text-brand-foreground`}>{t("assistant1")}</p>
          <p className={`${bubble} justify-self-end bg-muted`}>{t("customer2")}</p>
          <p className={`${bubble} bg-brand text-brand-foreground`}>{t("assistant2")}</p>
        </div>
      </div>
      <div className="absolute -bottom-5 left-1/2 w-max max-w-[95%] -translate-x-1/2 rounded-xl bg-foreground px-4 py-2 text-sm text-background shadow-lg">
        🔔 {t("caught")}
      </div>
    </figure>
  );
}

async function Problem() {
  const t = await getTranslations("Landing.problem");
  const items = t.raw("items") as Item[];
  return (
    <section className="border-y bg-muted/40">
      <div className={`${container} grid gap-8 py-16`}>
        <h2 className="max-w-2xl text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          {t("title")}
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.title}
              className="grid gap-2 rounded-2xl bg-background p-5 ring-1 ring-foreground/10"
            >
              <h3 className="font-medium">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const SALES_ICONS = ["📅", "➕", "🔁"];

/** The three moves that turn a chat into money; examples are labelled as examples. */
async function Sales() {
  const t = await getTranslations("Landing.sales");
  const moves = t.raw("moves") as (Item & { example: string })[];
  return (
    <section id="sales" className="scroll-mt-16">
      <div className={`${container} grid gap-10 py-16`}>
        <div className="grid max-w-2xl gap-2">
          <p className="text-sm font-medium tracking-wide text-brand uppercase">{t("eyebrow")}</p>
          <h2 className="text-3xl font-semibold tracking-tight text-balance">{t("title")}</h2>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          {moves.map((move, i) => (
            <li
              key={move.title}
              className="grid content-start gap-3 rounded-2xl p-6 ring-1 ring-foreground/10"
            >
              <span className="flex items-center gap-3">
                <span aria-hidden className="grid size-10 place-items-center rounded-xl bg-brand/10 text-xl">
                  {SALES_ICONS[i]}
                </span>
                <span className="text-sm font-medium text-muted-foreground">{i + 1}</span>
              </span>
              <h3 className="text-lg font-medium">{move.title}</h3>
              <p className="text-sm text-muted-foreground">{move.text}</p>
              <p className="w-fit max-w-full rounded-2xl rounded-tl-sm bg-brand px-3.5 py-2 text-sm text-brand-foreground">
                {move.example}
              </p>
            </li>
          ))}
        </ol>
        <div className="grid gap-4 rounded-3xl bg-foreground p-6 text-background sm:grid-cols-[1fr_auto] sm:items-center sm:p-8">
          <div className="grid gap-1">
            <p className="text-xs tracking-wide uppercase opacity-70">{t("result.label")}</p>
            <p className="text-2xl font-semibold text-balance sm:text-3xl">{t("result.line")}</p>
            <p className="text-sm opacity-70">{t("result.note")}</p>
          </div>
          <Link href="/sign-up" className={buttonVariants({ size: "lg", variant: "secondary" })}>
            {t("cta")}
          </Link>
        </div>
      </div>
    </section>
  );
}

/** For businesses that already run their own systems: what those systems don't show. */
async function Established() {
  const t = await getTranslations("Landing.established");
  const items = t.raw("items") as (Item & { status: "ready" | "soon" })[];
  return (
    <section id="established" className="scroll-mt-16 border-y bg-muted/40">
      <div className={`${container} grid gap-10 py-16`}>
        <div className="grid max-w-2xl gap-2">
          <p className="text-sm font-medium tracking-wide text-brand uppercase">{t("eyebrow")}</p>
          <h2 className="text-3xl font-semibold tracking-tight text-balance">{t("title")}</h2>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {items.map((item) => (
            <div
              key={item.title}
              className="grid content-start gap-2 rounded-2xl bg-background p-6 ring-1 ring-foreground/10"
            >
              <span
                className={
                  item.status === "ready"
                    ? "w-fit rounded-full bg-brand/15 px-2 py-0.5 text-xs font-medium text-brand"
                    : "w-fit rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                }
              >
                {t(`status.${item.status}`)}
              </span>
              <h3 className="text-lg font-medium">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
        <p className="rounded-2xl bg-background p-5 text-center text-lg font-medium text-balance ring-1 ring-foreground/10">
          {t("quote")}
        </p>
      </div>
    </section>
  );
}

async function Stats() {
  const t = await getTranslations("Landing.stats");
  const showcase = await getShowcase();
  // Every number comes from the product catalog; nothing is invented
  const stats = [
    { value: showcase.ideas, label: t("ideas") },
    { value: showcase.groups.length, label: t("groups") },
    { value: showcase.engines, label: t("engines") },
    { value: 7, label: t("days") },
  ].filter((s) => s.value > 0);
  return (
    <section className={`${container} grid grid-cols-2 gap-6 py-12 sm:grid-cols-4`}>
      {stats.map((s) => (
        <div key={s.label} className="grid gap-1 text-center">
          <span className="text-4xl font-semibold tracking-tight text-brand tabular-nums">{s.value}</span>
          <span className="text-sm text-muted-foreground">{s.label}</span>
        </div>
      ))}
    </section>
  );
}

async function How() {
  const t = await getTranslations("Landing.how");
  const steps = t.raw("steps") as Item[];
  return (
    <section id="how" className="scroll-mt-16">
      <div className={`${container} grid gap-10 py-16`}>
        <div className="grid gap-2 text-center">
          <h2 className="text-3xl font-semibold tracking-tight">{t("title")}</h2>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          {steps.map((step, i) => (
            <li
              key={step.title}
              className="grid content-start gap-3 rounded-2xl p-6 ring-1 ring-foreground/10"
            >
              <span className="grid size-9 place-items-center rounded-full bg-brand font-semibold text-brand-foreground">
                {i + 1}
              </span>
              <h3 className="text-lg font-medium">{step.title}</h3>
              <p className="text-sm text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const FEATURE_ICONS = ["💬", "📅", "🛡️", "🧠", "📈", "🔒", "🏬", "⭐"];

async function Features() {
  const t = await getTranslations("Landing.features");
  const items = t.raw("items") as Item[];
  return (
    <section id="features" className="scroll-mt-16 border-y bg-muted/40">
      <div className={`${container} grid gap-10 py-16`}>
        <h2 className="text-center text-3xl font-semibold tracking-tight">{t("title")}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item, i) => (
            <div
              key={item.title}
              className="grid content-start gap-2 rounded-2xl bg-background p-5 ring-1 ring-foreground/10"
            >
              <span aria-hidden className="text-2xl">
                {FEATURE_ICONS[i]}
              </span>
              <h3 className="font-medium">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

async function Sectors() {
  const t = await getTranslations("Landing.sectors");
  const locale = await getLocale();
  const { groups } = await getShowcase();
  if (!groups.length) return null;
  return (
    <section id="sectors" className="scroll-mt-16">
      <div className={`${container} grid gap-10 py-16`}>
        <div className="grid gap-2 text-center">
          <h2 className="text-3xl font-semibold tracking-tight">{t("title")}</h2>
          <p className="mx-auto max-w-2xl text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <article
              key={g.slug}
              className="grid content-start gap-3 rounded-2xl p-5 ring-1 ring-foreground/10"
            >
              <div>
                <p className="text-xs font-medium tracking-wide text-brand uppercase">
                  {locale === "en" ? g.nameEn : g.nameTr}
                </p>
                <h3 className="text-lg font-medium">{g.featured?.sector}</h3>
              </div>
              <p className="text-sm">
                <span className="text-muted-foreground">{t("pain")}: </span>
                {g.featured?.painPoint}
              </p>
              <p className="rounded-lg bg-brand/10 p-3 text-sm">
                <span className="font-medium text-brand">{t("win")}: </span>
                {g.featured?.trialWin}
              </p>
              {g.sectors.length > 1 && (
                <p className="text-xs text-muted-foreground" title={g.sectors.join(", ")}>
                  {t("more", { count: g.sectors.length - 1 })}
                </p>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

async function Trial() {
  const t = await getTranslations("Landing.trial");
  const items = t.raw("items") as Item[];
  return (
    <section className="bg-foreground text-background">
      <div className={`${container} grid gap-10 py-16`}>
        <h2 className="text-center text-3xl font-semibold tracking-tight">{t("title")}</h2>
        <div className="grid gap-6 sm:grid-cols-3">
          {items.map((item) => (
            <div key={item.title} className="grid gap-2 text-center">
              <h3 className="text-lg font-medium">{item.title}</h3>
              <p className="text-sm opacity-75">{item.text}</p>
            </div>
          ))}
        </div>
        <Link
          href="/sign-up"
          className={buttonVariants({
            size: "lg",
            className:
              "h-11 justify-self-center bg-brand px-6 text-base text-brand-foreground hover:bg-brand/90",
          })}
        >
          {t("cta")}
        </Link>
      </div>
    </section>
  );
}

async function FaqSection() {
  const t = await getTranslations("Landing.faq");
  const items = t.raw("items") as Faq[];
  return (
    <section id="faq" className="scroll-mt-16">
      <div className={`${container} grid max-w-3xl gap-8 py-16`}>
        <h2 className="text-center text-3xl font-semibold tracking-tight">{t("title")}</h2>
        <div className="grid gap-3">
          {items.map((item) => (
            <details key={item.q} className="group rounded-xl p-4 ring-1 ring-foreground/10 open:bg-muted/40">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                {item.q}
                <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 text-sm text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

async function Contact() {
  const t = await getTranslations("Landing.contact");
  const tn = await getTranslations("Landing.nav");
  // Set in .env; the section falls back to the trial button when they are empty
  const email = process.env.CONTACT_EMAIL;
  const whatsapp = process.env.CONTACT_WHATSAPP?.replace(/\D/g, "");
  return (
    <section id="contact" className="scroll-mt-16 border-t bg-muted/40">
      <div className={`${container} grid justify-items-center gap-4 py-16 text-center`}>
        <h2 className="text-3xl font-semibold tracking-tight">{t("title")}</h2>
        <p className="text-muted-foreground">{t("subtitle")}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {whatsapp && (
            <a
              href={`https://wa.me/${whatsapp}`}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({
                size: "lg",
                className: "h-11 bg-brand px-5 text-brand-foreground hover:bg-brand/90",
              })}
            >
              {t("whatsapp")}
            </a>
          )}
          {email && (
            <a
              href={`mailto:${email}`}
              className={buttonVariants({ size: "lg", variant: "outline", className: "h-11 px-5" })}
            >
              {t("email")}
            </a>
          )}
          <Link href="/sign-up" className={buttonVariants({ size: "lg", className: "h-11 px-5" })}>
            {tn("cta")}
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">{t("fallback")}</p>
      </div>
    </section>
  );
}

async function Footer() {
  const t = await getTranslations("Landing.footer");
  const tc = await getTranslations("Common");
  return (
    <footer className="border-t">
      <div
        className={`${container} flex flex-wrap items-center justify-between gap-2 py-6 text-sm text-muted-foreground`}
      >
        <span>
          © {tc("appName")}. {t("rights")}
        </span>
        <span>{t("data")}</span>
      </div>
    </footer>
  );
}
