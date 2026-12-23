import { APP_ID, TELEMETRY_URL, track, withRef } from '../telemetry/index.ts';
import { SUPPORT_HIDDEN } from './support.ts';
import { useProjectList } from './useProjectList.ts';

export type Project = {
  id: string;
  kind: 'game' | 'tool' | 'writing';
  name: string;
  blurb: string;
  url: string;
  /** Its page on the author's site, or '' if it has none. */
  page: string;
  source: string;
  show: boolean;
};
/** Where voluntary support goes; an empty upiId or kofi hides that option. */
export type SupportSettings = { upiId: string; upiName: string; upiQr: string; kofi: string };
export type ProjectList = { author: { name: string; home: string; github: string }; support: SupportSettings; projects: Project[] };

const ORDER: Record<Project['kind'], number> = { game: 0, tool: 1, writing: 2 };

/** The author's other projects, with links to this game's page and the author's home page. */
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
  const list = useProjectList(source, fetchList);
  const others = list.projects.filter((p) => p.show && p.id !== APP_ID).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  if (others.length === 0) return null;
  const page = list.projects.find((p) => p.id === APP_ID)?.page;
  const firstName = list.author.name.split(' ')[0];

  return (
    <section className="more-projects" aria-label={heading ? undefined : 'More projects'} aria-labelledby={heading ? 'more-projects-title' : undefined}>
      {heading && <h2 id="more-projects-title">More by {firstName}</h2>}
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
      <p className="more-projects-all">
        {/* That page has a Support section, so builds without Support leave the link out. */}
        {page && !SUPPORT_HIDDEN && (
          <a href={withRef(page)} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'project-page', place })}>
            About this game
          </a>
        )}
        {list.author.home && (
          <a href={withRef(list.author.home)} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'home', place })}>
            About {firstName}
          </a>
        )}
        <a href={list.author.github} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'github-profile', place })}>
          Everything on GitHub
        </a>
      </p>
    </section>
  );
}
