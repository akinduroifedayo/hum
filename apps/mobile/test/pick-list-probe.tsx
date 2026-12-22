import type { ReservationHost } from "@hum/session";
import type { RefObject } from "react";
import { type HostInstance, type ScrollViewInstance, View } from "react-native";
import { PartsRequired } from "../src/work-orders/PartsRequired";
import { usePickListArrival } from "../src/work-orders/pick-list-arrival.ts";

export function PickListProbe({
  host,
  asked,
  onPage,
  above,
  content,
  scroll,
  seen,
}: {
  host: ReservationHost;
  asked: boolean;
  onPage: boolean;
  above: number;
  content: RefObject<HostInstance | null>;
  scroll: RefObject<ScrollViewInstance | null>;
  seen: (arrival: ReturnType<typeof usePickListArrival>) => void;
}) {
  const arrival = usePickListArrival(asked, onPage, scroll);
  seen(arrival);
  return (
    <View ref={content} onLayout={arrival.follow}>
      <View style={{ height: above }} />
      <PartsRequired {...host} pickList={arrival.target} />
    </View>
  );
}
