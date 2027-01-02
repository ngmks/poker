import './style.css';
import { loadConnection } from './ai/relay';
import { normalizeCode } from './net/protocol';
import { Session, type SavedGame } from './session';
import { connectScreen } from './ui/connect';
import { guestScreen, hostScreen, joinScreen } from './ui/friends';
import { startSettings } from './ui/settings';
import { setupScreen } from './ui/setup';
import { tableScreen } from './ui/table';
import { watchUpdates } from './update';

startSettings();
const root = document.getElementById('app')!;
const home = () => {
  setupScreen(root, {
    play,
    connect: () => connectScreen(root, home),
    host: (saved) => { hostScreen(root, home, saved); scrollTo(0, 0); },
    join: (code) => { joinScreen(root, home, code); scrollTo(0, 0); },
    rejoin: (code) => { guestScreen(root, home, code); scrollTo(0, 0); },
  });
  scrollTo(0, 0);
};
const play = (game: SavedGame) => {
  tableScreen(root, new Session(game, loadConnection()), home);
  scrollTo(0, 0);
};
// Lien d'invitation : le code est déjà rempli.
const invited = normalizeCode(new URLSearchParams(location.search).get('table') ?? '');
if (location.search) history.replaceState(null, '', location.pathname);
if (invited) joinScreen(root, home, invited);
else home();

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
