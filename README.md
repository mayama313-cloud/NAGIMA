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

設定で音を1つ選び「生成 / キャッシュ使用」を押すと、その音が未生成の場合だけ API を呼び出します。「再生成」はキャッシュがあっても送信します。生成にはクレジットが必要です。出力先は public/audio/generated、フリー版は public/audio/free です。API はローカル専用です。静的ファイルだけを配信する場合は API が動作しないため、開発サーバーか `npm.cmd run preview` を使用してください。

## 検証

- `npm.cmd test` で戦闘シミュレーションと模擬 HTTP 応答のテストを実行します。実際の課金リクエストはありません。
- `npm.cmd run build` で型検査と本番ビルドを実行します。
- ゲーム時間は 1/128 秒単位で更新します。長時間の停止後は追いつき処理を125ミリ秒までに制限します。ブラウザのタイマー遅延や GPU 負荷によって実効レートは変動します。
- 実装の参照先は [Stable Audio Playground](https://platform.stability.ai/playground) と [フリー音源の配布元一覧](https://github.com/Mcamento8/open-game-sfx-index/blob/main/SOURCES.md) です。
