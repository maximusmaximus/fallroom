import { useCallback, useEffect, useRef, useState } from "react";
import { P2PRoom, type PeerInfo } from "@/lib/multiplayer";
import { remote, ingest, notifyRemote, type Wire } from "@/fidget/remote";
import { tilt } from "@/fidget/tilt";

export type LinkPhase = "off" | "wait" | "live" | "down";

function peerId(role: "host" | "pad") {
  const tail = Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, "x");
  return `${role === "host" ? "h" : "p"}${tail}`;
}

export function usePairLink(role: "host" | "pad" | null, code: string) {
  const [phase, setPhase] = useState<LinkPhase>("off");
  const [failed, setFailed] = useState(false);
  const roomRef = useRef<P2PRoom | null>(null);

  useEffect(() => {
    if (!role || code.length < 4) {
      setPhase("off");
      setFailed(false);
      return;
    }
    let dead = false;
    const room = new P2PRoom({
      room: `fr-${code}`,
      selfId: peerId(role),
      name: role,
      onConnected: () => {
        if (!dead) setPhase((current) => (current === "live" ? current : "wait"));
      },
      onPeersChanged: (peers: PeerInfo[]) => {
        const up = peers.some((peer) => peer.connectionState === "connected");
        const blocked = peers.some((peer) => peer.connectionState === "failed");
        remote.linked = up;
        remote.failed = blocked && !up;
        if (!up) {
          remote.hasGyro = false;
          if (!window.matchMedia("(pointer: coarse)").matches) tilt.device = false;
        }
        notifyRemote();
        if (!dead) {
          setFailed(blocked && !up);
          setPhase(up ? "live" : "wait");
        }
      },
      onMessage: (_from, data) => {
        ingest(data, role);
      },
    });
    roomRef.current = room;
    remote.linked = false;
    remote.failed = false;
    notifyRemote();
    remote.publish = (toys, selected) => {
      room.send({ t: "roster", toys, selected });
    };
    setPhase("wait");
    setFailed(false);
    void room.join().catch(() => {
      if (!dead) setPhase("down");
    });
    return () => {
      dead = true;
      remote.linked = false;
      remote.failed = false;
      remote.hasGyro = false;
      remote.publish = null;
      remote.roster = [];
      notifyRemote();
      roomRef.current = null;
      room.close();
      if (!window.matchMedia("(pointer: coarse)").matches) tilt.device = false;
    };
  }, [role, code]);

  const send = useCallback((data: Wire) => {
    const room = roomRef.current;
    if (!room) return;
    if (data.t === "gyro") room.broadcast(data);
    else room.send(data);
  }, []);

  return { phase, failed, send };
}
