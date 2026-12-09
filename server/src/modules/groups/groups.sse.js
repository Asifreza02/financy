import { EventEmitter } from 'node:events';

const emitter = new EventEmitter();
emitter.setMaxListeners(200);

export function broadcastGroupEvent(groupId, eventType, payload) {
  emitter.emit(`group:${groupId}`, {
    eventType,
    payload,
    timestamp: new Date().toISOString(),
  });
}

export function subscribeGroupEvents(groupId, listener) {
  const channel = `group:${groupId}`;
  emitter.on(channel, listener);
  return () => emitter.off(channel, listener);
}
