"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractPalette } from "@/lib/palette";
import { createDemoAction } from "./actions";

export interface DemoDefaults {
  prospectId: string;
  sectorTemplateId: string;
  businessName: string;
  city: string;
  phone: string;
  services: string[];
}

export function DemoBuilder({
  defaults,
  appUrl,
  demoKey,
}: {
  defaults: DemoDefaults;
  appUrl: string;
  demoKey: string | null;
}) {
  const t = useTranslations("Admin.demo");
  const locale = useLocale();
  const [name, setName] = useState(defaults.businessName);
  const [color, setColor] = useState("#0f9d6b");
  const [palette, setPalette] = useState<string[]>([]);
  const [about, setAbout] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState(defaults.city);
  const [phone, setPhone] = useState(defaults.phone);
  const [services, setServices] = useState(defaults.services.map((s) => ({ name: s, price: "" })));
  const nextKey = useRef(defaults.services.length);
  const [keys, setKeys] = useState(() => defaults.services.map((_, i) => i));
  const [key, setKey] = useState(demoKey);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  const link = key ? `${appUrl}/${locale}/c/${key}` : null;

  async function onImage(file: File | undefined) {
    if (!file) return;
    const colors = await extractPalette(file);
    setPalette(colors);
    if (colors[0]) setColor(colors[0]);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(false);
    startTransition(async () => {
      const result = await createDemoAction(locale, {
        prospectId: defaults.prospectId,
        sectorTemplateId: defaults.sectorTemplateId,
        businessName: name,
        brandColor: color,
        about: about || undefined,
        address: address || undefined,
        city: city || undefined,
        phone: phone || undefined,
        services: services.filter((s) => s.name.trim()),
      });
      if ("key" in result) setKey(result.key);
      else setError(true);
    });
  }

  return (
    <section className="grid gap-4">
      <div>
        <h3 className="font-medium">{t("title")}</h3>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>

      {link && (
        <div className="grid gap-2 rounded-lg p-3 ring-1 ring-brand/40" data-testid="demo-ready">
          <p className="text-sm font-medium text-brand">✓ {t("ready")}</p>
          <code className="truncate rounded bg-muted px-2 py-1 text-xs">{link}</code>
          <div className="flex flex-wrap gap-2">
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ size: "sm" })}
            >
              {t("open")}
            </a>
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? t("copied") : t("copy")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("aiNote")}</p>
        </div>
      )}

      {/* Once the demo exists the form is only needed to change it */}
      {key ? (
        <details className="rounded-lg p-3 ring-1 ring-foreground/10">
          <summary className="cursor-pointer text-sm font-medium">{t("edit")}</summary>
          <div className="mt-3">
            <form onSubmit={onSubmit} className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="demo-name">{t("businessName")}</Label>
                <Input
                  id="demo-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  required
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="demo-color">{t("color")}</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="demo-color"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-9 w-12 cursor-pointer rounded border border-input bg-transparent"
                    aria-label={t("pickColor")}
                  />
                  <Input
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    pattern="#[0-9a-fA-F]{6}"
                    className="w-28 font-mono"
                    aria-label={t("color")}
                  />
                  <span className="h-9 flex-1 rounded-lg" style={{ background: color }} />
                </div>
                <Label htmlFor="demo-image" className="text-xs font-normal text-muted-foreground">
                  {t("fromImage")}
                </Label>
                <Input
                  id="demo-image"
                  type="file"
                  accept="image/*"
                  onChange={(e) => onImage(e.target.files?.[0])}
                />
                {palette.length > 0 && (
                  <div className="flex gap-2" data-testid="palette">
                    {palette.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        aria-label={c}
                        className={`size-8 rounded-full ring-offset-2 ${c === color ? "ring-2 ring-foreground" : "ring-1 ring-foreground/20"}`}
                        style={{ background: c }}
                      />
                    ))}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">{t("fromImageHint")}</p>
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="demo-about">{t("about")}</Label>
                <Input
                  id="demo-about"
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  placeholder={t("aboutPlaceholder")}
                  maxLength={400}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="demo-city">{t("city")}</Label>
                  <Input
                    id="demo-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    maxLength={80}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="demo-phone">{t("phone")}</Label>
                  <Input
                    id="demo-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={40}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="demo-address">{t("address")}</Label>
                <Input
                  id="demo-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  maxLength={300}
                />
              </div>

              <div className="grid gap-2">
                <p className="text-sm font-medium">{t("services")}</p>
                <p className="text-xs text-muted-foreground">{t("servicesHint")}</p>
                {services.map((s, i) => (
                  <div key={keys[i]} className="grid grid-cols-[1fr_6rem_auto] items-center gap-2">
                    <Input
                      aria-label={`${t("serviceName")} ${i + 1}`}
                      value={s.name}
                      onChange={(e) =>
                        setServices((all) =>
                          all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)),
                        )
                      }
                      maxLength={120}
                    />
                    <Input
                      aria-label={`${t("servicePrice")} ${i + 1}`}
                      placeholder={t("servicePrice")}
                      inputMode="decimal"
                      value={s.price}
                      onChange={(e) =>
                        setServices((all) =>
                          all.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)),
                        )
                      }
                      maxLength={20}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={services.length === 1}
                      onClick={() => {
                        setServices((all) => all.filter((_, j) => j !== i));
                        setKeys((all) => all.filter((_, j) => j !== i));
                      }}
                    >
                      {t("remove")}
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => {
                    setServices((all) => [...all, { name: "", price: "" }]);
                    setKeys((all) => [...all, nextKey.current++]);
                  }}
                >
                  + {t("addService")}
                </Button>
              </div>

              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {t("invalid")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  disabled={pending}
                  className="bg-brand text-brand-foreground hover:bg-brand/90"
                >
                  {key ? t("update") : t("create")}
                </Button>
                {key && <span className="text-xs text-muted-foreground">{t("updateNote")}</span>}
              </div>
            </form>
          </div>
        </details>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="demo-name">{t("businessName")}</Label>
            <Input
              id="demo-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="demo-color">{t("color")}</Label>
            <div className="flex items-center gap-2">
              <input
                id="demo-color"
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 w-12 cursor-pointer rounded border border-input bg-transparent"
                aria-label={t("pickColor")}
              />
              <Input
                value={color}
                onChange={(e) => setColor(e.target.value)}
                pattern="#[0-9a-fA-F]{6}"
                className="w-28 font-mono"
                aria-label={t("color")}
              />
              <span className="h-9 flex-1 rounded-lg" style={{ background: color }} />
            </div>
            <Label htmlFor="demo-image" className="text-xs font-normal text-muted-foreground">
              {t("fromImage")}
            </Label>
            <Input
              id="demo-image"
              type="file"
              accept="image/*"
              onChange={(e) => onImage(e.target.files?.[0])}
            />
            {palette.length > 0 && (
              <div className="flex gap-2" data-testid="palette">
                {palette.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-label={c}
                    className={`size-8 rounded-full ring-offset-2 ${c === color ? "ring-2 ring-foreground" : "ring-1 ring-foreground/20"}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t("fromImageHint")}</p>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="demo-about">{t("about")}</Label>
            <Input
              id="demo-about"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder={t("aboutPlaceholder")}
              maxLength={400}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="demo-city">{t("city")}</Label>
              <Input id="demo-city" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="demo-phone">{t("phone")}</Label>
              <Input
                id="demo-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={40}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="demo-address">{t("address")}</Label>
            <Input
              id="demo-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              maxLength={300}
            />
          </div>

          <div className="grid gap-2">
            <p className="text-sm font-medium">{t("services")}</p>
            <p className="text-xs text-muted-foreground">{t("servicesHint")}</p>
            {services.map((s, i) => (
              <div key={keys[i]} className="grid grid-cols-[1fr_6rem_auto] items-center gap-2">
                <Input
                  aria-label={`${t("serviceName")} ${i + 1}`}
                  value={s.name}
                  onChange={(e) =>
                    setServices((all) => all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                  }
                  maxLength={120}
                />
                <Input
                  aria-label={`${t("servicePrice")} ${i + 1}`}
                  placeholder={t("servicePrice")}
                  inputMode="decimal"
                  value={s.price}
                  onChange={(e) =>
                    setServices((all) => all.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))
                  }
                  maxLength={20}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={services.length === 1}
                  onClick={() => {
                    setServices((all) => all.filter((_, j) => j !== i));
                    setKeys((all) => all.filter((_, j) => j !== i));
                  }}
                >
                  {t("remove")}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => {
                setServices((all) => [...all, { name: "", price: "" }]);
                setKeys((all) => [...all, nextKey.current++]);
              }}
            >
              + {t("addService")}
            </Button>
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t("invalid")}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={pending}
              className="bg-brand text-brand-foreground hover:bg-brand/90"
            >
              {key ? t("update") : t("create")}
            </Button>
            {key && <span className="text-xs text-muted-foreground">{t("updateNote")}</span>}
          </div>
        </form>
      )}
    </section>
  );
}
