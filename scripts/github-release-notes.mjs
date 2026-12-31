export async function generateNotes(_config, { nextRelease, lastRelease, env }) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL = "https://api.github.com" } = env;
  if (!GITHUB_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPOSITORY ?? "")) {
    throw new Error("GitHub release notes require GITHUB_TOKEN and GITHUB_REPOSITORY.");
  }

  const payload = {
    tag_name: nextRelease.gitTag,
    target_commitish: nextRelease.gitHead,
    ...(lastRelease.gitTag && { previous_tag_name: lastRelease.gitTag }),
  };
  let response;
  try {
    response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/releases/generate-notes`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${GITHUB_TOKEN}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("GitHub release notes request failed.");
  }
  if (!response.ok)
    throw new Error(`GitHub release notes request failed (HTTP ${response.status}).`);
  let body;
  try {
    ({ body } = await response.json());
  } catch {
    throw new Error("GitHub release notes response was invalid.");
  }
  if (typeof body !== "string" || !body.trim()) {
    throw new Error("GitHub release notes response was empty or invalid.");
  }
  return body;
}
