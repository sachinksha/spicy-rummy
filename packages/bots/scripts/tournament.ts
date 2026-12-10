// Usage: npm run tournament -w @spicy-rummy/bots -- [games] [seed]
import { easyBot, hardBot, mediumBot } from '../src/bot.ts';
import { runTournament } from '../src/tournament.ts';

const games = Number(process.argv[2] ?? 30);
const seed = process.argv[3] ?? 'tournament';
const started = performance.now();
const standings = runTournament({ bots: [easyBot, mediumBot, hardBot], games, seed });
console.table(standings);
console.log(`${games} games in ${((performance.now() - started) / 1000).toFixed(1)} s`);
