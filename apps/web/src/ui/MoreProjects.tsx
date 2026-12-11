import { useEffect, useState } from 'react';
import { APP_ID, TELEMETRY_URL, track, withRef } from '../telemetry/index.ts';
import { BUILT_IN_PROJECTS } from './projects.ts';

export type Project = { id: string; kind: 'game' | 'tool' | 'writing'; name: string; blurb: string; url: string; source: string; show: boolean };
export type ProjectList = { author: { name: string; github: string }; projects: Project[] };

const ORDER: Record<Project['kind'], number> = { game: 0, tool: 1, writing: 2 };

const isList = (v: unknown): v is ProjectList =>
  typeof v === 'object' && v !== null && Array.isArray((v as ProjectList).projects) && typeof (v as ProjectList).author?.github === 'string';

/**
 * The author's other projects. Shows the copy built into the game at once (so ad blockers and
 * offline play still see it), then refreshes from the shared list in game-telemetry.
 */
export function MoreProjects({
  source = TELEMETRY_URL,
  fetchList = fetch,
  place = 'setup',
  heading = true,
}: {
  source?: string;
  fetchList?: typeof fetch;
  /** Where it is shown, for link_click events. */
  place?: string;
  /** False inside a dialog that already has a title. */
  heading?: boolean;
}) {
  const [list, setList] = useState<ProjectList>(BUILT_IN_PROJECTS);
  useEffect(() => {
    if (!source) return;
    let live = true;
    fetchList(`${source.replace(/\/+$/, '')}/v1/projects`)
      .then((r) => (r.ok ? (r.json() as Promise<unknown>) : null))
      .then((value) => live && isList(value) && setList(value))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [source, fetchList]);

  const others = list.projects.filter((p) => p.show && p.id !== APP_ID).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  if (others.length === 0) return null;

  return (
    <section className="more-projects" aria-label={heading ? undefined : 'More projects'} aria-labelledby={heading ? 'more-projects-title' : undefined}>
      {heading && <h2 id="more-projects-title">More by {list.author.name.split(' ')[0]}</h2>}
      <ul>
        {others.map((p) => (
          <li key={p.id}>
            <a href={withRef(p.url)} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: p.id, place })}>
              {p.name}
            </a>
            {p.kind !== 'game' && <span className="tag">{p.kind}</span>}
            <small>{p.blurb}</small>
          </li>
        ))}
      </ul>
      <a className="more-projects-all" href={list.author.github} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'github-profile', place })}>
        Everything on GitHub
      </a>
    </section>
  );
}
