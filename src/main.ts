import './style.css';
import { loadConnection } from './ai/relay';
import { Session, type SavedGame } from './session';
import { connectScreen } from './ui/connect';
import { setupScreen } from './ui/setup';
import { tableScreen } from './ui/table';
import { watchUpdates } from './update';

const root = document.getElementById('app')!;
const home = () => {
  setupScreen(root, { play, connect: () => connectScreen(root, home) });
  scrollTo(0, 0);
};
const play = (game: SavedGame) => {
  tableScreen(root, new Session(game, loadConnection()), home);
  scrollTo(0, 0);
};
home();

/**
 * App installée sur iPhone : la hauteur annoncée oublie la barre d'état, d'où une bande vide en bas de la table.
 * L'app y occupe tout l'écran, on prend donc la taille de l'écran. Ailleurs, le CSS garde 100dvh.
 */
const fitScreen = () => {
  const { width, height } = screen;
  const portrait = innerHeight > innerWidth;
  const [w, full] = portrait ? [Math.min(width, height), Math.max(width, height)] : [Math.max(width, height), Math.min(width, height)];
  const whole = (navigator as { standalone?: boolean }).standalone === true && innerWidth === w && full - innerHeight < 100;
  if (whole) document.documentElement.style.setProperty('--screen', `${full}px`);
  else document.documentElement.style.removeProperty('--screen');
};
fitScreen();
addEventListener('resize', fitScreen);

if (import.meta.env.PROD) watchUpdates();
