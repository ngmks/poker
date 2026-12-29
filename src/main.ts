import './style.css';
import { loadConnection } from './ai/relay';
import { Session, type SavedGame } from './session';
import { connectScreen } from './ui/connect';
import { setupScreen } from './ui/setup';
import { tableScreen } from './ui/table';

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

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js');
}
