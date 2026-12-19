import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

type GraphQL = <T>(query: string, variables: Record<string, string | null>) => T;

interface Discussion {
  id: string;
  body: string;
  title: string;
  url: string;
}

interface DiscussionPage {
  nodes: Discussion[];
  pageInfo: { hasNextPage: boolean; endCursor: string };
}

export function publishTideDiscussion(graphql: GraphQL, repo: string, month: string, body: string): string {
  const marker = `<!-- ebb-tide-report:${month} -->`;
  const [first, heading] = body.split("\n", 2);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/u.test(month) || first !== marker || !heading?.startsWith("# Tide report — ")) {
    throw new Error("The generated Tide report does not match the requested month.");
  }
  const title = heading.slice(2);
  const content = body.trimEnd();
  const [owner, name] = repo.split("/");
  if (!owner || !name) throw new Error("Expected the GitHub repository as OWNER/NAME.");
  const { repository } = graphql<{ repository: { id: string; discussionCategory: { id: string } | null } }>(
    `query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) { id discussionCategory(slug: "announcements") { id } }
    }`,
    { owner, name },
  );
  const categoryId = repository.discussionCategory?.id;
  if (!categoryId) throw new Error("The Announcements discussion category is unavailable.");

  let existing: Discussion | undefined;
  let after: string | null = null;
  do {
    const page: { repository: { discussions: DiscussionPage } } = graphql(
      `query($owner: String!, $name: String!, $after: String) {
        repository(owner: $owner, name: $name) {
          discussions(first: 20, after: $after) {
            nodes { id title body url }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { owner, name, after },
    );
    const { nodes, pageInfo } = page.repository.discussions;
    for (const discussion of nodes) {
      if (discussion.body.startsWith(marker + "\n")) {
        if (existing) throw new Error(`Multiple Tide discussions match ${month}.`);
        existing = discussion;
      } else if (discussion.title === title) {
        throw new Error(`A discussion with the Tide title already exists for ${month} without the report marker.`);
      }
    }
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (after !== null);

  if (existing?.title === title && existing.body.trimEnd() === content) return existing.url;

  if (existing) {
    return graphql<{ updateDiscussion: { discussion: Discussion } }>(
      `mutation($id: ID!, $title: String!, $body: String!) {
        updateDiscussion(input: { discussionId: $id, title: $title, body: $body }) { discussion { url } }
      }`,
      { id: existing.id, title, body: content },
    ).updateDiscussion.discussion.url;
  }
  return graphql<{ createDiscussion: { discussion: Discussion } }>(
    `mutation($repositoryId: ID!, $categoryId: ID!, $title: String!, $body: String!) {
      createDiscussion(input: { repositoryId: $repositoryId, categoryId: $categoryId, title: $title, body: $body }) {
        discussion { url }
      }
    }`,
    { repositoryId: repository.id, categoryId, title, body: content },
  ).createDiscussion.discussion.url;
}

const github: GraphQL = (query, variables) =>
  JSON.parse(
    execFileSync("gh", ["api", "graphql", "--input", "-"], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
      input: JSON.stringify({ query, variables }),
    }),
  ).data;

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [repo, month, path] = process.argv.slice(2);
  if (!repo || !month || !path) throw new Error("Expected OWNER/NAME, YYYY-MM and a report Markdown path.");
  console.log(publishTideDiscussion(github, repo, month, await readFile(path, "utf8")));
}
