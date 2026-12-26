import { DEFAULT_MQTT_BROKERS, type MqttBrokerConfig } from './mqtt-signaling.js';

export {
  createMqttSignaling,
  DEFAULT_MQTT_BROKERS,
  DEFAULT_MQTT_TIMING,
  PUBLIC_STUN_SERVERS,
  type MqttBrokerConfig,
  type MqttSignalingOptions,
  type MqttTiming,
} from './mqtt-signaling.js';
export { MqttConnection, type BrokerTransport, type MqttConnectionOptions } from './connection.js';
export { AUTO_SIGNALING, createAutoSignaling, isAutoSignalingUrl, probeSignalingServer } from './auto.js';

/** Signaling URL scheme that selects the public MQTT brokers instead of a Socket.IO server. */
export const MQTT_SIGNALING = 'mqtt:';

export function isMqttSignalingUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith(MQTT_SIGNALING);
}

/**
 * "mqtt:" selects the default public brokers; "mqtt:wss://a/mqtt,wss://b/mqtt" a custom list. A bare ws(s)://
 * URL list is also read as brokers.
 */
export function parseMqttSignalingUrl(url: string): MqttBrokerConfig[] {
  const rest = isMqttSignalingUrl(url) ? url.trim().slice(MQTT_SIGNALING.length) : url;
  const urls = rest
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => /^wss?:\/\//i.test(part));
  if (urls.length === 0) return DEFAULT_MQTT_BROKERS;
  return urls.map((brokerUrl) => DEFAULT_MQTT_BROKERS.find((known) => known.url === brokerUrl) ?? { url: brokerUrl });
}
