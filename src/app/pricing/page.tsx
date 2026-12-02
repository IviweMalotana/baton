import Link from "next/link";
import type { Metadata } from "next";
import { APP_NAME } from "@/lib/brand";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Pricing — ${APP_NAME}`,
  description:
    "Baton plans: Explorer, Pro, Team, Business and Enterprise, plus methodology packs.",
};

type Tier = {
  name: string;
  price: string;
  unit: string;
  detail: string;
  cta: string;
  href: string;
  primary?: boolean;
};

const TIERS: Tier[] = [
  {
    name: "Explorer",
    price: "$0",
    unit: "no card",
    detail: "1 seat · 3 requests a month · BABOK, Scrum and BDD",
    cta: "Start",
    href: "/register",
  },
  {
    name: "Pro",
    price: "$99",
    unit: "per user, per month",
    detail: "1 seat · 30 requests · core packs + 1 premium pack",
    cta: "Choose Pro",
    href: "/register?type=ba",
    primary: true,
  },
  {
    name: "Team",
    price: "$499",
    unit: "per month",
    detail: "Up to 5 seats · 100 requests · core + 3 premium packs · approval inbox",
    cta: "Choose Team",
    href: "/register?type=company",
  },
  {
    name: "Business",
    price: "$1,499",
    unit: "per month",
    detail: "Up to 15 seats · 300 requests · all standard packs · audit export",
    cta: "Choose Business",
    href: "/register?type=company",
  },
  {
    name: "Enterprise",
    price: "From $25k",
    unit: "per year",
    detail: "Custom seats and requests · custom and private packs · private deployment",
    cta: "Talk to us",
    href: "/register?type=company",
  },
];

type Pack = {
  name: string;
  price: string;
  where: string;
};

const PACKS: Pack[] = [
  {
    name: "IREB · BCS · IQBBA · ISTQB",
    price: "$49 / month",
    where: "Pro and above",
  },
  {
    name: "SAFe · PMBOK · PRINCE2 · TOGAF",
    price: "$99 / month",
    where: "Team and above",
  },
  {
    name: "Regulated / audit",
    price: "$199 / month",
    where: "Business and above",
  },
];

const TERMS: string[] = [
  "First approved BRD in 14 days, or onboarding is refunded.",
  "No pull request without human approval.",
  "Export your data at any time.",
];

export default async function PricingPage() {
  const user = await getCurrentUser();

  return (
    <div className="site info-page">
      <section className="site-panel">
        <header className="site-nav">
          <Link href="/" className="brand" aria-label={`${APP_NAME} home`}>
            <span className="brand-dot" aria-hidden />
            {APP_NAME}
          </Link>
          <nav className="site-links" aria-label="Primary">
            <Link href="/pricing">Pricing</Link>
            <Link href="/security">Security</Link>
            <Link href="/login">Sign in</Link>
            <Link href="/register" className="btn small">
              Start
            </Link>
          </nav>
        </header>

        <div className="info-head">
          <h1>Pricing</h1>
          <p>
            One request is one full pipeline run: discovery, BRD, impact, plan,
            Jira tickets, build, and CI plus browser checks where connected.
          </p>
        </div>
      </section>

      <section className="site-panel" aria-label="Plans">
        <div className="tiers">
          {TIERS.map((tier) => (
            <div className="tier" key={tier.name}>
              <h2>{tier.name}</h2>
              <p className="tier-price">
                {tier.price}
                <span>{tier.unit}</span>
              </p>
              <p className="tier-meta">{tier.detail}</p>
              <Link
                href={
                  user && tier.name !== "Explorer" && tier.cta !== "Talk to us"
                    ? "/settings/billing"
                    : tier.href
                }
                className={tier.primary ? "btn small" : "btn small secondary"}
              >
                {tier.cta}
              </Link>
            </div>
          ))}
        </div>
        <p className="info-note">
          Annual billing is two months free. Extra requests are $10–$20 each,
          capped and visible.
        </p>
      </section>

      <section className="site-panel info-block">
        <h2>Methodology packs</h2>
        <p className="info-note">
          BABOK, Scrum, BDD and Lean UX are included on every plan. Packs add
          artefacts, gates and stage notes to the pipeline.
        </p>
        <dl className="facts">
          {PACKS.map((pack) => (
            <div className="fact" key={pack.name}>
              <dt>{pack.name}</dt>
              <dd>
                {pack.price} · {pack.where}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="site-panel info-block">
        <h2>Terms</h2>
        <ul className="terms">
          {TERMS.map((term) => (
            <li key={term}>{term}</li>
          ))}
        </ul>
      </section>

      <footer className="site-footer">
        <span>
          © {new Date().getFullYear()} {APP_NAME}. A senior BA, on tap.
        </span>
        <nav aria-label="Footer">
          <Link href="/security">Security</Link>
          <Link href="/login">Sign in</Link>
          <Link href="/register">Create account</Link>
        </nav>
      </footer>
    </div>
  );
}
