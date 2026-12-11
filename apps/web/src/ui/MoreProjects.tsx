import { useEffect, useState } from 'react';
import { APP_ID, TELEMETRY_URL, track, withRef } from '../telemetry/index.ts';

export type Project = { id: string; kind: 'game' | 'tool' | 'writing'; name: string; blurb: string; url: string; source: string; show: boolean };
type ProjectList = { author: { name: string; github: string }; projects: Project[] };

const ORDER: Record<Project['kind'], number> = { game: 0, tool: 1, writing: 2 };

/** The author's other projects, from the shared list in game-telemetry (one list for every game). */
export function MoreProjects({ source = TELEMETRY_URL, fetchList = fetch }: { source?: string; fetchList?: typeof fetch }) {
  const [list, setList] = useState<ProjectList | null>(null);
  useEffect(() => {
    if (!source) return;
    let live = true;
    fetchList(`${source.replace(/\/+$/, '')}/v1/projects`)
      .then((r) => (r.ok ? (r.json() as Promise<ProjectList>) : null))
      .then((value) => live && value && setList(value))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [source, fetchList]);

  const others = (list?.projects ?? []).filter((p) => p.show && p.id !== APP_ID).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  if (!list || others.length === 0) return null;

  return (
    <section className="more-projects" aria-labelledby="more-projects-title">
      <h2 id="more-projects-title">More by {list.author.name.split(' ')[0]}</h2>
      <ul>
        {others.map((p) => (
          <li key={p.id}>
            <a href={withRef(p.url)} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: p.id, place: 'more-projects' })}>
              {p.name}
            </a>
            {p.kind !== 'game' && <span className="tag">{p.kind}</span>}
            <small>{p.blurb}</small>
          </li>
        ))}
      </ul>
      <a className="more-projects-all" href={list.author.github} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'github-profile', place: 'more-projects' })}>
        Everything on GitHub
      </a>
    </section>
  );
}
