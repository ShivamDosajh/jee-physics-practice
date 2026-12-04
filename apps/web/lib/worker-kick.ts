import "server-only";
import { after } from "next/server";

/**
 * Asks GitHub Actions to start the worker (hosted setup without an always-on worker; see README).
 * Does nothing unless GITHUB_DISPATCH_TOKEN and GITHUB_WORKER_REPO are set. Runs after the
 * response is sent, and never fails the request.
 */
export function kickWorker() {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  const repo = process.env.GITHUB_WORKER_REPO;
  if (!token || !repo) return;
  after(async () => {
    try {
      const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/worker.yml/dispatches`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: JSON.stringify({ ref: process.env.GITHUB_WORKER_REF || "main" }),
      });
      if (!res.ok) console.error(`worker dispatch failed: ${res.status} ${await res.text()}`);
    } catch (err) {
      console.error("worker dispatch failed", err);
    }
  });
}
