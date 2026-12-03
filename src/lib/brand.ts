/**
 * Product branding in one place. Change APP_NAME here to rename the whole app
 * (UI, PR titles, generated docs). BRANCH_PREFIX names the branches the builder
 * creates.
 */
export const APP_NAME = "Baton";
export const APP_TAGLINE =
  "A senior BA, on tap. Listen to the stakeholder, confirm the brief, and turn it into requirements, Jira tickets and a reviewed pull request.";
export const BRANCH_PREFIX = "baton";

/**
 * Public security/privacy contact. Override with SECURITY_EMAIL in production
 * so the trust page, DPAs and incident notices point at a monitored mailbox.
 */
export const SECURITY_EMAIL = process.env.SECURITY_EMAIL ?? "security@baton.app";
