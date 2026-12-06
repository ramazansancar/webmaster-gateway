import { parse } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";
import { SaxesParser } from "saxes";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { GatewayError, operation, webUrl } from "../../core.js";
import type { Provider } from "../../core.js";
import type { PublicFetch } from "../../public-web.js";

const docFormat = "http://www.sitemaps.org/schemas/sitemap/0.9";
const limitBytes = 52_428_800;
const options = { method: "POST", permission: "public HTTP read" } as const;

type Node = DefaultTreeAdapterTypes.Node;
function inspectTags(html: string) {
  const canonical: string[] = [];
  const hreflang: { language: string; url: string }[] = [];
  const robots: { agent: string; content: string; inHead: boolean }[] = [];
  const jsonLd: unknown[] = [];
  let base: string | undefined;
  const stack: Node[] = [parse(html)];
  while (stack.length) {
    const node = stack.pop()!;
    if ("childNodes" in node) for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
    if (!("tagName" in node) || node.namespaceURI !== "http://www.w3.org/1999/xhtml") continue;
    const attr = (name: string) => node.attrs.find(item => item.name === name)?.value;
    const href = attr("href");
    const rel = attr("rel")?.toLowerCase().split(/\s+/) ?? [];
    if (node.tagName === "base" && href && base === undefined) base = href;
    if (node.tagName === "link" && href && rel.includes("canonical")) canonical.push(href);
    const language = attr("hreflang");
    if (node.tagName === "link" && href && language && rel.includes("alternate")) hreflang.push({ language, url: href });
    const agent = attr("name")?.toLowerCase();
    const content = attr("content");
    if (node.tagName === "meta" && agent && content && /^(?:robots|[a-z][a-z0-9_-]*bot(?:-[a-z]+)?)$/.test(agent)) robots.push({ agent, content, inHead: node.parentNode?.nodeName === "head" });
    if (node.tagName === "script" && attr("type")?.trim().toLowerCase() === "application/ld+json") {
      try {
        jsonLd.push(JSON.parse(node.childNodes.map(child => "value" in child ? child.value : "").join("")));
      } catch { /* Invalid JSON-LD cannot establish eligibility. */ }
    }
  }
  return { canonical, hreflang, robots, base, jsonLd };
}

export function indexingEligibility(html: string) {
  const { jsonLd } = inspectTags(html);
  const types = (obj: unknown): string[] => {
    if (obj === null || typeof obj !== "object" || !("@type" in obj)) return [];
    const value: unknown = obj["@type"];
    return (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string")
      .map(item => item.replace(/^https?:\/\/schema\.org\//, ""));
  };
  const dateValue = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
  const job = z.object({
    title: z.string().trim().min(1), description: z.string().trim().min(1), datePosted: dateValue,
    hiringOrganization: z.object({ name: z.string().trim().min(1) }),
    jobLocation: z.union([z.object({ address: z.unknown() }), z.array(z.object({ address: z.unknown() })).min(1)]).optional(),
    jobLocationType: z.string().optional(), applicantLocationRequirements: z.unknown().optional(),
  });
  const video = z.object({ name: z.string().trim().min(1), uploadDate: dateValue, thumbnailUrl: z.union([webUrl, z.array(webUrl).min(1)]) });
  const broadcast = z.object({ isLiveBroadcast: z.literal(true), startDate: z.iso.datetime({ offset: true }) });
  const stack = jsonLd.map(entry => ({ entry, inherited: false }));
  const eligible = new Set<string>();
  while (stack.length) {
    const { entry, inherited } = stack.pop()!;
    if (Array.isArray(entry)) { for (const item of entry) stack.push({ entry: item, inherited }); continue; }
    if (entry === null || typeof entry !== "object") continue;
    const context = "@context" in entry ? entry["@context"] : undefined;
    const schemaContext = context === undefined ? inherited : typeof context === "string" && /^https?:\/\/schema\.org\/?$/.test(context);
    if (schemaContext && types(entry).includes("JobPosting")) {
      const info = job.safeParse(entry);
      if (info.success && (info.data.jobLocation || (info.data.jobLocationType === "TELECOMMUTE" && info.data.applicantLocationRequirements))) eligible.add("JobPosting");
    }
    if (schemaContext && types(entry).includes("VideoObject") && video.safeParse(entry).success && "publication" in entry) {
      const publications = Array.isArray(entry.publication) ? entry.publication : [entry.publication];
      if (publications.some(item => types(item).includes("BroadcastEvent") && broadcast.safeParse(item).success)) eligible.add("BroadcastEvent");
    }
    if ("@graph" in entry) stack.push({ entry: entry["@graph"], inherited: schemaContext });
  }
  return [...eligible];
}

export function hasGeneralNoindex(html: string) {
  return inspectTags(html).robots.some(item => item.inHead && item.agent === "robots" && noindex(item.content));
}

export function noindex(value: string) {
  return /(?:^|[\s,:;])(?:noindex|none)(?:$|[\s,;])/.test(value.toLowerCase());
}

export function parseSitemap(bytes: Buffer) {
  let kind: "urlset" | "sitemapindex" | undefined;
  const locations: string[] = [];
  let depth = 0;
  let collecting = false;
  let record = false;
  let count = 0;
  let loc = "";
  let recordHasLocation = false;
  const parser = new SaxesParser({ xmlns: true });
  parser.on("doctype", () => { throw new Error("DOCTYPE"); });
  parser.on("opentag", tag => {
    depth++;
    if (depth === 1) {
      if (tag.uri !== docFormat || (tag.local !== "urlset" && tag.local !== "sitemapindex")) throw new Error("root");
      kind = tag.local;
    }
    if (depth === 2) {
      record = tag.uri === docFormat && tag.local === (kind === "urlset" ? "url" : "sitemap");
      recordHasLocation = false;
      if (record && ++count > 50_000) throw new Error("entry count");
    }
    if (depth === 3 && record && tag.uri === docFormat && tag.local === "loc") {
      if (recordHasLocation) throw new Error("duplicate location");
      collecting = true;
      loc = "";
    } else if (collecting && depth > 3) throw new Error("nested location");
  });
  const append = (value: string) => { if (collecting) loc += value; };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", () => {
    if (depth === 3 && collecting) {
      collecting = false;
      loc = loc.trim();
      if (loc.length > 2048 || !webUrl.safeParse(loc).success) throw new Error("location");
      locations.push(loc);
      recordHasLocation = true;
    }
    if (depth === 2 && record && !recordHasLocation) throw new Error("missing location");
    depth--;
  });
  try {
    const content = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes, { maxOutputLength: limitBytes }) : bytes;
    if (content.length > limitBytes) throw new Error("size");
    parser.write(new TextDecoder("utf-8", { fatal: true }).decode(content)).close();
    if (!kind) throw new Error("missing root");
    return { kind, locations };
  } catch {
    throw new GatewayError(422, "invalid_sitemap", "Invalid sitemap XML or sitemap limit exceeded.");
  }
}

function headerLinks(value: string | null) {
  if (!value) return [];
  return [...value.matchAll(/<([^<>]+)>\s*((?:;\s*[\w-]+\s*=\s*(?:"[^"]*"|[^;,\s]+)\s*)*)/g)].map(match => {
    const params = new Map([...match[2]!.matchAll(/;\s*([\w-]+)\s*=\s*(?:"([^"]*)"|([^;,\s]+))/g)]
      .map(item => [item[1]!.toLowerCase(), item[2] ?? item[3]]));
    return { href: match[1]!, rel: params.get("rel")?.toLowerCase().split(/\s+/) ?? [], language: params.get("hreflang") };
  });
}

export function seo(fetch: PublicFetch): Provider {
  return {
    id: "seo", state: "configured", source: "Public website HTTP",
    access: "Public HTTP(S), standard ports and DNS; no website credentials",
    operations: {
      url_check: operation(z.strictObject({ url: webUrl }), { ...options, summary: "Check HTTP, canonical, robots noindex and hreflang" }, async ({ url }) => {
        const reply = await fetch(url);
        const meta = reply.headers.get("content-type")?.toLowerCase().includes("text/html")
          ? inspectTags(reply.bytes.toString("utf8")) : { canonical: [], hreflang: [], robots: [], base: undefined };
        const base = URL.parse(meta.base ?? reply.url, reply.url) ?? new URL(reply.url);
        const absolute = (href: string, against: string | URL) => {
          const target = URL.parse(href, against);
          return target && ["http:", "https:"].includes(target.protocol) && !target.username && !target.password ? target.href : null;
        };
        const links = headerLinks(reply.headers.get("link"));
        const headers = reply.headers.get("x-robots-tag");
        return { data: {
          requestedUrl: url, finalUrl: reply.url, status: reply.status, redirects: reply.redirects ?? [],
          canonical: [...new Set([...meta.canonical.map(item => absolute(item, base)),
            ...links.filter(item => item.rel.includes("canonical")).map(item => absolute(item.href, reply.url))].filter(Boolean))],
          hreflang: [...meta.hreflang.map(item => ({ language: item.language, url: absolute(item.url, base) })),
            ...links.filter(item => item.rel.includes("alternate") && item.language)
              .map(item => ({ language: item.language, url: absolute(item.href, reply.url) }))],
          robotsMeta: meta.robots.map(({ inHead: _inHead, ...item }) => item), xRobotsTag: headers,
          noindexDirectiveFound: noindex(headers ?? "") || meta.robots.some(item => noindex(item.content)),
        } };
      }),
      robots: operation(z.strictObject({ url: webUrl }), { ...options, summary: "Read robots.txt and sitemap directives" }, async ({ url }) => {
        const target = new URL("/robots.txt", url).href;
        const reply = await fetch(target, { maxBytes: 512_000 });
        const rules: { field: string; value: string }[] = [];
        const groups: { userAgents: string[]; rules: { field: "allow" | "disallow"; value: string }[] }[] = [];
        if (reply.status >= 200 && reply.status < 300) {
          let group: (typeof groups)[number] | undefined;
          for (const line of reply.bytes.toString("utf8").split(/\r\n?|\n/)) {
            const match = /^\s*(user-agent|allow|disallow|sitemap)\s*:\s*([^#]*)/i.exec(line);
            if (!match) continue;
            const field = match[1]!.toLowerCase();
            const value = match[2]!.trim();
            rules.push({ field, value });
            if (field === "user-agent" && value) {
              if (!group || group.rules.length) {
                group = { userAgents: [], rules: [] };
                groups.push(group);
              }
              group.userAgents.push(value);
            } else if (group && (field === "allow" || field === "disallow")) {
              group.rules.push({ field, value });
            }
          }
        }
        return { data: { url: reply.url, status: reply.status, rules, groups,
          sitemaps: rules.filter(rule => rule.field === "sitemap").map(rule => rule.value) } };
      }),
      sitemap: operation(z.strictObject({
        url: webUrl, maxDocuments: z.int().min(1).max(30).default(10), limit: z.int().min(1).max(50000).default(1000),
      }), { ...options, summary: "Read XML sitemaps and follow same-origin sitemap indexes" }, async ({ url, maxDocuments, limit }) => {
        const pending = [new URL(url).href];
        const origin = new URL(url).origin;
        const visited = new Set<string>();
        const urls = new Set<string>();
        const errors: { url: string; code: string }[] = [];
        const deadline = Date.now() + 30_000;
        let truncated = false;
        for (const current of pending) {
          if (visited.has(current)) continue;
          if (visited.size >= maxDocuments || Date.now() > deadline) { truncated = true; break; }
          visited.add(current);
          try {
            const reply = await fetch(current, { maxBytes: limitBytes, sameOrigin: true });
            if (reply.status < 200 || reply.status >= 300) throw new GatewayError(502, "sitemap_http_error", "Could not retrieve sitemap.");
            const { kind, locations } = parseSitemap(reply.bytes);
            for (const location of locations) {
              if (kind === "sitemapindex") {
                const child = new URL(location);
                if (child.origin !== origin) {
                  if (errors.length < 100) errors.push({ url: child.href, code: "cross_origin_sitemap" });
                } else if (pending.length < maxDocuments * 5) pending.push(child.href);
                else truncated = true;
              } else if (urls.has(location) || urls.size < limit) urls.add(location);
              else truncated = true;
            }
          } catch (error) {
            if (visited.size === 1) throw error;
            if (!(error instanceof GatewayError)) throw error;
            if (errors.length < 100) errors.push({ url: current, code: error.code });
          }
        }
        return { data: { url, urls: [...urls], documents: visited.size, errors, truncated } };
      }),
    },
  };
}
