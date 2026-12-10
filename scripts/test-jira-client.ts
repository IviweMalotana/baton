/**
 * Offline integration test for the Jira REST v3 client.
 *
 * Run: npx tsx scripts/test-jira-client.ts
 */

import {
  addIssueComment,
  createIssue,
  getIssue,
  listIssues,
  listProjects,
  listTransitions,
  textToAdf,
  transitionIssue,
  verifyConnection,
  type JiraConnectionConfig,
} from "../src/lib/jira/client";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const calls: { method: string; path: string; body?: unknown }[] = [];
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}
function text(body: string, status: number): Response {
  return new Response(body, { status });
}

const cfg: JiraConnectionConfig = {
  baseUrl: "https://acme.atlassian.net",
  email: "ba@acme.test",
  apiToken: "token",
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  const path = new URL(url).pathname + new URL(url).search;
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  calls.push({ method, path, body });

  if (method === "GET" && path === "/rest/api/3/myself") {
    return json({ accountId: "acc-1", displayName: "Ada", emailAddress: "ba@acme.test" });
  }
  if (method === "GET" && path === "/rest/api/3/project/search?orderBy=name") {
    return json({ values: [{ key: "ENG", name: "Engineering", projectTypeKey: "software" }] });
  }
  if (method === "GET" && path.startsWith("/rest/api/3/search/jql?")) {
    return json({
      issues: [
        {
          key: "ENG-1",
          fields: {
            summary: "Checkout fails",
            status: { name: "In Progress" },
            issuetype: { name: "Bug" },
            assignee: { displayName: "Ada" },
            priority: { name: "High" },
            parent: { key: "ENG-100" },
            updated: "2026-12-01T10:00:00.000Z",
            customfield_10020: [{ name: "Sprint 12", state: "active" }],
          },
        },
      ],
    });
  }
  if (method === "GET" && path === "/rest/api/3/issue/ENG-1") {
    return json({
      key: "ENG-1",
      fields: {
        summary: "Checkout fails",
        status: { name: "In Progress" },
        issuetype: { name: "Bug" },
        assignee: { displayName: "Ada" },
        priority: { name: "High" },
        parent: null,
        updated: "2026-12-01T10:00:00.000Z",
      },
    });
  }
  if (method === "GET" && path === "/rest/api/3/issue/ENG-404") {
    return text("Issue does not exist", 404);
  }
  if (method === "GET" && path === "/rest/api/3/issue/ENG-1/transitions") {
    return json({ transitions: [{ id: "31", name: "Done", to: { id: "3", name: "Done" } }] });
  }
  if (method === "POST" && path === "/rest/api/3/issue/ENG-1/transitions") {
    return json({ ok: true });
  }
  if (method === "POST" && path === "/rest/api/3/issue/ENG-1/comment") {
    return json({ id: "comment-1" });
  }
  if (method === "POST" && path === "/rest/api/3/issue") {
    return json({ key: "ENG-2" });
  }
  return text(`Unexpected ${method} ${path}`, 500);
}) as typeof fetch;

async function main() {
  console.log("Jira REST client\n");

  const me = await verifyConnection(cfg);
  check("verifies credentials", me.accountId === "acc-1" && me.displayName === "Ada");

  const projects = await listProjects(cfg);
  check("lists projects", projects[0]?.key === "ENG");

  const issues = await listIssues(cfg, "ENG", { maxResults: 5 });
  check("lists issues", issues.issues[0]?.key === "ENG-1");
  check("maps status/type/priority", issues.issues[0]?.status === "In Progress" && issues.issues[0]?.issueType === "Bug" && issues.issues[0]?.priority === "High");
  check("maps active sprint", issues.issues[0]?.sprint === "Sprint 12");
  check("maps parent", issues.issues[0]?.parentKey === "ENG-100");

  const issue = await getIssue(cfg, "ENG-1");
  check("reads one issue", issue.summary.key === "ENG-1" && issue.summary.assignee === "Ada");

  const transitions = await listTransitions(cfg, "ENG-1");
  check("lists transitions", transitions[0]?.id === "31" && transitions[0]?.to.name === "Done");

  await transitionIssue(cfg, "ENG-1", "31");
  check("posts a transition", calls.some((c) => c.method === "POST" && c.path.endsWith("/transitions") && JSON.stringify(c.body).includes('"31"')));

  await addIssueComment(cfg, "ENG-1", "Status update");
  check("posts a comment as ADF", calls.some((c) => c.method === "POST" && c.path.endsWith("/comment") && JSON.stringify(c.body).includes("Status update")));

  const created = await createIssue(cfg, {
    projectKey: "ENG",
    issueType: "Story",
    summary: "New story",
    description: "Body",
    parentKey: "ENG-100",
  });
  check("creates an issue with a parent", created.key === "ENG-2" && calls.some((c) => c.method === "POST" && c.path === "/rest/api/3/issue" && JSON.stringify(c.body).includes('"parent"')));

  const adf = textToAdf("- one\n- two\n\nParagraph");
  check("converts bullets to ADF", JSON.stringify(adf).includes("bulletList") && JSON.stringify(adf).includes("Paragraph"));

  let missing = false;
  try {
    await getIssue(cfg, "ENG-404");
  } catch (err) {
    missing = String(err).includes("404");
  }
  check("throws on a Jira 404", missing);

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: Jira read, transition, comment, create and ADF operations behave correctly.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    globalThis.fetch = originalFetch;
  });
