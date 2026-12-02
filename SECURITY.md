# Security

CNSim runs on your own computer. Nothing is sent over the internet, there are no accounts, and the app's server listens on this computer only.

## What the app does

- **The app's server** (`./start.sh`, `npm run dev`, or the downloaded release) listens on `localhost` and answers only a browser on this computer that addresses it as this computer. It never sets cross-origin headers, so another web page open in your browser cannot read from it. The link to the game and the icon files are served only to the app itself.
- **Do not make it listen on other computers** (for example `vite --host`): the server then hands out the project's files and the link to your game to anyone who can reach it. There is no setting to do it, and it is not supported.
- **The link to Factorio** is a UDP socket on this computer (`--enable-lua-udp`). The mod never runs code it receives: a request picks one of a fixed set of operations. Another program on your computer could send those same few requests (put a blueprint in your cursor, watch a circuit, change the speed, pause); in multiplayer pausing and the speed need an admin. See [factorio-mod/README.md](factorio-mod/README.md).
- **Share links and blueprints** come from other people. The app refuses those that unpack to more than 32 MB, or hold more than 100,000 entities or 300,000 wires, and shows what a link says only after reading it as data, never as code.
- **Icons** are read from your own Factorio installation, by the app's server, from the folder you choose in `cnsim.config.json`.

## Reporting a problem

Please report a vulnerability privately, through the repository's **Security** tab ("Report a vulnerability"), and not as a public issue. Say what you did, what happened, and the version (Help → bottom of the dialog).
