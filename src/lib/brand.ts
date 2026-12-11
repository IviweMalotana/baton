/**
 * Product branding in one place. Change APP_NAME here to rename the whole app
 * (UI, PR titles, generated docs). BRANCH_PREFIX names the branches the builder
 * creates.
 */
export const APP_NAME = "MyLittleBA";
export const APP_TAGLINE =
  "Your little BA, on tap. Turn a stakeholder request into an approved brief, stories, diagrams, UX and a plan the team can build.";
export const BRANCH_PREFIX = "mylittleba";

/**
 * Public security/privacy contact. Override with SECURITY_EMAIL in production
 * so the trust page, DPAs and incident notices point at a monitored mailbox.
 */
export const SECURITY_EMAIL = process.env.SECURITY_EMAIL ?? "security@mylittleba.com";
