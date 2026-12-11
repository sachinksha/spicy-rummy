/** The game's logo (the favicon), shown beside the title. Decorative: the title says the name. */
export function Logo({ size = 36 }: { size?: number }) {
  return <img className="logo" src="/favicon.svg" alt="" width={size} height={size} />;
}
