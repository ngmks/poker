import type { PlayerSpec, Quota } from '../../relay/src/roster';
import type { Action, Hand } from '../engine/hand';
import { describeEvent, openingBrief, situation, toAction, type TableInfo } from './prompt';
import { requestDecision, type Connection, type Turn } from './relay';

export interface Choice {
  action: Action;
  speech: string;
  reason: string;
  quota?: Quota;
}

/**
 * Un adversaire IA : sa propre conversation, qui ne contient que ses cartes et les
 * événements publics. La conversation est reprise à zéro à chaque main ; la mémoire entre
 * les mains passe par les statistiques et résumés publics.
 */
export class AiAgent {
  private turns: Turn[] = [];
  private seen = 0;
  private hand: Hand | null = null;

  constructor(readonly id: string, readonly spec: PlayerSpec, private readonly connection: Connection) {}

  async decide(hand: Hand, info: TableInfo, signal: AbortSignal): Promise<Choice> {
    if (this.hand !== hand) {
      this.hand = hand;
      this.turns = [];
      this.seen = 0;
    }
    const news = hand.events.slice(this.seen).map((e) => describeEvent(e, info.names));
    const text = [
      this.turns.length ? '' : openingBrief(hand, this.id, info, this.spec.level),
      news.length ? `Ce qui vient de se passer :\n${news.join('\n')}` : '',
      situation(hand, this.id, this.spec.level),
    ].filter(Boolean).join('\n\n');
    const question: Turn = { role: 'user', content: text };

    const reply = await requestDecision(this.connection, this.spec, [...this.turns, question], signal);
    // Enregistré seulement en cas de succès : après un échec, la même question est reposée.
    this.turns.push(question, { role: 'assistant', content: JSON.stringify(reply.decision) });
    this.seen = hand.events.length;
    return {
      action: toAction(reply.decision, hand.legal()),
      speech: reply.decision.replique.trim().slice(0, 160),
      reason: reply.decision.raisonnement.trim().slice(0, 400),
      quota: reply.quota,
    };
  }
}
