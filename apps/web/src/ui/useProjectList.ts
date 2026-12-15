import { useEffect, useState } from 'react';
import { TELEMETRY_URL } from '../telemetry/index.ts';
import type { ProjectList } from './MoreProjects.tsx';
import { BUILT_IN_PROJECTS } from './projects.ts';

const isList = (v: unknown): v is ProjectList =>
  typeof v === 'object' && v !== null && Array.isArray((v as ProjectList).projects) && typeof (v as ProjectList).author?.github === 'string';

/** A fetched list over the built-in one, so a field an older collector lacks keeps its built-in value. */
const merge = (v: ProjectList): ProjectList => ({
  author: { ...BUILT_IN_PROJECTS.author, ...v.author },
  support: { ...BUILT_IN_PROJECTS.support, ...v.support },
  projects: v.projects.map((p) => ({ ...p, page: p.page ?? '' })),
});

// One request per page load, shared by the footer, the Support dialog and the list.
const requests = new WeakMap<typeof fetch, Map<string, Promise<ProjectList | null>>>();
function request(source: string, fetchList: typeof fetch): Promise<ProjectList | null> {
  const bySource = requests.get(fetchList) ?? new Map<string, Promise<ProjectList | null>>();
  requests.set(fetchList, bySource);
  let pending = bySource.get(source);
  if (!pending) {
    pending = fetchList(`${source.replace(/\/+$/, '')}/v1/projects`)
      .then((r) => (r.ok ? (r.json() as Promise<unknown>) : null))
      .then((value) => (isList(value) ? merge(value) : null))
      .catch(() => null);
    bySource.set(source, pending);
  }
  return pending;
}

/**
 * The shared project list and Support settings from game-telemetry. Returns the copy built into
 * the game at once (so ad blockers and offline play still see it), then the fetched one.
 */
export function useProjectList(source: string = TELEMETRY_URL, fetchList: typeof fetch = fetch): ProjectList {
  const [list, setList] = useState<ProjectList>(BUILT_IN_PROJECTS);
  useEffect(() => {
    if (!source) return;
    let live = true;
    void request(source, fetchList).then((value) => live && value && setList(value));
    return () => {
      live = false;
    };
  }, [source, fetchList]);
  return list;
}
