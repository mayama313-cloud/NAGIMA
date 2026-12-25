// チャットの中身とボットの反応（画面には触れない）。オンライン対応時は send を通信に置き換える。
export type Channel = "team" | "all";
export type ChatMessage = {
  id: number; // 発言者。0は自分
  name: string;
  ally: boolean;
  channel: Channel;
  text: string;
};
export type ChatView = {
  bomb: boolean;
  round: number;
  winner: number;
  matchWinner: number;
  lastAllyKiller?: number; // 追加: 最後にキルした味方の id
  players: { id: number; name: string; team: number; hp: number }[];
  awp: boolean; // 自分がAWPを持っている
};
type Side = "ally" | "enemy";
type Pending = {
  at: number;
  side: Side;
  channel: Channel;
  pool: string[];
  preferredId?: number;
  fixedText?: string;
};
const cooldown = 5000; // 同じボットが次に話せるまで

export function createChat(toxic: () => boolean, random: () => number = Math.random) {
  let queue: Pending[] = [],
    last: ChatView | undefined,
    lastBot = -1,
    spoke = new Map<number, number>(),
    replyAt = -Infinity;
  const listeners: ((m: ChatMessage) => void)[] = [];
  const emit = (m: ChatMessage) => listeners.forEach((f) => f(m));
  const chance = (p: number) => random() < p;
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];

  function plan(
    now: number,
    side: Side,
    pool: string[],
    channel?: Channel,
    delay = 800,
    preferredId?: number,
    fixedText?: string,
  ) {
    queue.push({
      at: now + delay + random() * 1700,
      side,
      pool,
      channel: channel ?? (side === "enemy" ? "all" : "team"),
      preferredId,
      fixedText,
    });
  }
  function toxicPool(side: Side, view: ChatView) {
    const pool = side === "ally"
      ? ["?", "what?", "why?", "lol", "noob"]
      : ["?", "noob", "you're too weak lol", "stop playing this game lol", "ggez"];
    if (side === "enemy" && view.awp) pool.push("stop using AWP noob");
    if (!view.matchWinner) pool.push("gg"); // 勝敗が決まる前の gg は煽り
    return pool;
  }
  // 連投しないボットを選んで発言させる
  function deliver(item: Pending, view: ChatView, now: number) {
    const myTeam = view.players[0].team;
    const baseCandidates = view.players.filter(
      (b) =>
        b.id !== 0 &&
        (b.team === myTeam) === (item.side === "ally") &&
        b.id !== lastBot &&
        now - (spoke.get(b.id) ?? -Infinity) >= cooldown,
    );
    if (!baseCandidates.length) return;

    // 最後にキルした味方が候補に含まれていれば優先する
    const preferred =
      item.preferredId !== undefined
        ? baseCandidates.find((b) => b.id === item.preferredId)
        : undefined;
    const bot = preferred ?? pick(baseCandidates);

    lastBot = bot.id;
    spoke.set(bot.id, now);
    emit({
      id: bot.id,
      name: bot.name,
      ally: item.side === "ally",
      channel: item.channel,
      text: item.fixedText ?? pick(item.pool),
    });
  }
  return {
    onMessage(f: (m: ChatMessage) => void) {
      listeners.push(f);
    },
    reset() {
      queue = [];
      last = undefined;
      lastBot = -1;
      spoke = new Map();
      replyAt = -Infinity;
    },
    // 自分の発言。定型の言葉には、味方が便乗することがある
    // 自分の発言。定型の言葉には、味方が便乗することがある
    send(text: string, channel: Channel, now: number) {
      const message = text.trim().slice(0, 100);
      if (!message) return;
      emit({ id: 0, name: last?.players[0].name ?? "YOU", ally: true, channel, text: message });
      if (!last?.bomb || now - replyAt < 5000) return;
      const word = message.toLowerCase().replace(/[!.\s]+$/, "");

      if (word === "ns") {
        if (!chance(0.6)) return;
        replyAt = now;
        const killerId = last.lastAllyKiller;
        const killer =
          killerId && killerId > 0
            ? last.players.find((p) => p.id === killerId && p.team === last!.players[0].team)
            : undefined;
        if (killer) {
          plan(now, "ally", ["ty"], channel, 800, killer.id, "ty");
        } else {
          plan(now, "ally", ["ns", "nc", "ty"], channel);
        }
        if (chance(0.3)) plan(now, "ally", ["ns", "nc", "ty"], channel, 1800);
        return;
      }

      const pool = word === "nt" ? ["nt", "next round"]
        : word === "sorry" ? ["np", "nt", "all good", "next round", "it's ok", "dont mind"]
        : word === "mb" ? ["np", "nt", "all good", "next round", "it's ok"]
        : word === "nc" ? ["ns", "nc", "ナイスー", "ナイス", "勝とうぜ", "good sh**t", "let's go"]
        : word === "nice" ? ["nc", "ナイスー", "ナイス", "これいける", "勝てる", "レッツゴ"]
        : word === "ns" ? ["ns", "nc", "ty", "ナイスー", "ナイス", "つよ", "えぐ", "うま"]
        : word === "gg" && last.matchWinner ? ["gg", "ggwp"]
        : undefined;
      if (!pool || !chance(0.6)) return;
      replyAt = now;
      plan(now, "ally", pool, channel);
      if (chance(0.3)) plan(now, "ally", pool, channel, 1800);
      if (word === "gg" && channel === "all" && chance(0.6)) plan(now, "enemy", pool);
    },
    // 毎フレーム呼ぶ。前回との差から、ラウンド終了と自分の死亡を見つける
    update(view: ChatView, now: number) {
      const before = last;
      last = view;
      if (before && view.round < before.round) queue = [];
      if (before && view.bomb) {
        const myTeam = view.players[0].team;
        if (view.winner && !before.winner) {
          const won = view.winner === myTeam;
          if (view.matchWinner) {
            if (chance(0.7)) plan(now, "ally", ["gg", "ggwp"], "all");
            if (chance(0.7)) plan(now, "enemy", ["gg", "ggwp"], "all", 1500);
          }
          if (won) {
            if (chance(0.35)) plan(now, "ally", ["nc", "ns"]);
          } else if (toxic() && chance(0.4)) {
            const side: Side = chance(0.5) ? "ally" : "enemy";
            plan(now, side, toxicPool(side, view));
          } else if (!view.matchWinner && chance(0.35)) {
            plan(now, "ally", ["nt", "mb"]);
          }
        }
        // 自分がやられた瞬間
        if (toxic() && before.players[0].hp > 0 && view.players[0].hp <= 0 && chance(0.3)) {
          const side: Side = chance(0.5) ? "ally" : "enemy";
          // 死亡後は武器が持ち替わるので、直前の状態を使う
          plan(now, side, toxicPool(side, { ...view, awp: before.awp }));
        }
      }
      const due = queue.filter((q) => q.at <= now);
      queue = queue.filter((q) => q.at > now);
      for (const item of due) deliver(item, view, now);
    },
  };
}
