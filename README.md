# NAGIMA ｜ 凪間

走りを止め、狙いが定まる一瞬に名前を付けました。舞台はコンテナとクレーンが並ぶ汐見埠頭です。

## Windows で起動

Node.js 26 でビルドとテストを確認しました。PowerShell で次のコマンドを実行し、表示された 127.0.0.1 の URL を Chrome または Edge で開きます。初めて別の PC で使う場合は先に `npm.cmd install` を実行してください。

```powershell
Set-Location D:\git\Web\FPS
npm.cmd run dev
```

タイトルでモードと装備を選び、出撃します。爆破では T が橙色の A または青色の B に入り、E を3秒押して設置します。CT は C4 の近くで E を5秒押して解除します。ラウンドは105秒、設置後は40秒です。装備は無料で選べます。デスマッチは時間制限のない練習形式です。

| 操作 | 入力 |
| --- | --- |
| 移動・ジャンプ | WASD・Space |
| 静音歩行・しゃがむ | Shift・Ctrl |
| 射撃・AWP の倍率変更 | 左・右クリック |
| 武器切替・装填 | 1 / 2 またはホイール・R |
| 設置・解除 | E 長押し |
| 装備選択・設定 | B・Esc |
| 死亡中の次回装備 | 1 AK、2 AWP、3 Pistol、4 Deagle |

## 音源

初期設定では生成済みキャッシュ、Kenney の CC0 音源、Web Audio 合成音の順で読み込みます。銃声のフリー版には金属の衝撃音と合成音を重ねます。読み込みに失敗した場合も合成音でプレイできます。タイトルと設定の Credits に使用中の配布元を表示します。

Stable Audio を使う場合は、プロジェクト直下で `notepad.exe .env` を開き、`STABILITY_API_KEY=` の右側にキーを貼り付けて保存します。.env.txt になっていないことを確認してください。キーを VITE_ で始まる変数に入れたり共有したりしないでください。PowerShell で Ctrl+C、続いて `npm.cmd run dev` で再起動します。

設定で音を1つ選び「生成 / キャッシュ使用」を押すと、その音が未生成の場合だけ API を呼び出します。「再生成」はキャッシュがあっても送信します。生成にはクレジットが必要です。出力先は public/audio/generated、フリー版は public/audio/free です。API はローカル専用です。生成ボタンは 127.0.0.1 の開発サーバー限定です。`npm.cmd run audio` は未生成の効果音を順に生成し、エラーが出れば中止します。BGM は対象外です。生成後は再ビルドしてください。

## Cloudflare Pages

Node.js 22.13 以降（ローカル検証は 26）で、ルートから `npm run build` を実行し、出力先を `dist` にします。生成済み MP3 をリポジトリに含めてください。ビルド・公開環境に API キーや Functions は不要です。静的配信ではビルド時に列挙した音源を直接読み込みます。フリー音源が未同梱なら合成音を使います。wrangler.jsonc は Workers 用の既存設定です。Pages を使う場合は Pages 側で出力先を指定してください。

設定はオリジンごとに localStorage に保存します。操作設定は重複時に交換し、復帰装備だけは死亡時専用の割り当てです。ホイールは1回の入力として扱うため、長押し操作にはキーやマウスボタンを推奨します。Esc はマウスロック解除に使えます。ゲーム中はキャンセル可能な既定動作を抑制しますが、Ctrl+W、Alt+F4 などブラウザ・OS が先に処理する操作は保証できません。

## 検証

- `npm.cmd test` で戦闘シミュレーション、模擬 HTTP 応答、模擬 DOM と音声グラフのテストを実行します。実際の課金リクエストはありません。
- `npm.cmd run build` で型検査と本番ビルドを実行します。
- ゲーム時間は 1/128 秒単位で更新します。長時間の停止後は追いつき処理を125ミリ秒までに制限します。ブラウザのタイマー遅延や GPU 負荷によって実効レートは変動します。
- 実装の参照先は [Stable Audio Playground](https://platform.stability.ai/playground) と [フリー音源の配布元一覧](https://github.com/Mcamento8/open-game-sfx-index/blob/main/SOURCES.md) です。

## 入力遅延の計測

開発サーバーのURLに `?latency=1` を付けて起動すると、計測が有効になります。プレイ中に開発者ツールのコンソールで `window.inputLatency.records` を確認してください。各記録の `eventAt` / `receivedAt` / `physicsAt` / `changedAt` / `drawnAt` は `performance.now()` と同じミリ秒基準で、物理Tick番号と描画フレーム番号も保存します。たとえば `physicsAt - receivedAt`、`changedAt - physicsAt`、`drawnAt - changedAt` で各区間を比較できます。記録は最大200件で、通常起動では計測しません。

`drawnAt` はWebGL描画コマンドを提出した時刻であり、モニターの走査表示完了時刻ではありません。実際の表示遅延やGC停止は、ブラウザーのPerformance記録や高速度撮影と併用して確認してください。
