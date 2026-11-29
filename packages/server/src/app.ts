// Construction du serveur Colyseus (partagée par index.ts et les tests).

import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { COOP_ROOM_NAME } from '@sokoban/core';
import { CoopRoom } from './CoopRoom';

export function createGameServer(): Server {
  const server = new Server({ transport: new WebSocketTransport(), greet: false });
  server.define(COOP_ROOM_NAME, CoopRoom);
  return server;
}
