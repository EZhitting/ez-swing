/** Answers about one swing, using that swing's numbers. */

function num(value) {
  return Number.isFinite(value) ? value : null;
}

function signed(value) {
  const text = value.toFixed(1);
  return value > 0 ? `+${text}` : text;
}

function fixes(metrics) {
  const items = [];
  const belt = metrics.table?.belt || {};
  const head = metrics.table?.head || {};
  const load = num(belt.load);
  const step = num(metrics.stride_length);
  const headNet = num(head.net);
  const beltStride = num(belt.stride);
  const beltNet = num(belt.net);
  const tilt = num(metrics.spine_angle);
  const braced = num(metrics.front_leg_contact);
  const planted = num(metrics.front_leg_plant);
  const ttc = num(metrics.time_to_contact);
  const extension = num(metrics.extension_ratio);
  const gap = num(metrics.launch_gap_inches);

  if (load != null && (load > -0.5 || load < -5)) {
    items.push(load > -0.5
      ? `Load is ${signed(load)} in. There is little or no gather. Let the belt move a little away from the pitcher before the front foot steps, then go. A good load is about −1 to −4 in.`
      : `Load is ${signed(load)} in. That is drifting, not a gather. Gather the belt back, stop, and then stride. Past about −5 in, the body is sliding away from the pitcher.`);
  } else if (load != null && (load > -1 || load < -4)) {
    items.push(`Load is ${signed(load)} in, close to the −1 to −4 in window. Aim for a small gather near −2 in, then stride.`);
  }

  if (step != null && step < 0) {
    items.push(`Stride length reads ${signed(step)} in. The front foot looks like it moved away from the pitcher. Check that the clip is open side and the pitcher side is right before changing the swing.`);
  } else if (step != null && (step < 6 || step > 14)) {
    items.push(step < 6
      ? `Stride length is ${signed(step)} in. The front foot barely stepped. Take a clearer step toward the pitcher, about 6 to 14 in, and land it.`
      : `Stride length is ${signed(step)} in. The step is long. Shorten it so the front foot lands under control, about 6 to 14 in toward the pitcher.`);
  }

  if (headNet != null && Math.abs(headNet) > 1) {
    items.push(headNet > 1
      ? `The head moved ${signed(headNet)} in toward the pitcher. Keep the head stacked over the back side while the belt gathers. A good head stays about −1 to +1 in.`
      : `The head moved ${signed(headNet)} in away from the pitcher. Stay tall and quiet with the head. Do not pull it back as the stride starts.`);
  }

  if (beltStride != null && beltStride < 1) {
    items.push(`After the load, the belt only moved ${signed(beltStride)} in. Once the gather is done, move the belt toward the pitcher into foot plant, about +1 to +4 in.`);
  }

  if (beltNet != null && (beltNet < 0 || beltNet > 5)) {
    items.push(beltNet > 5
      ? `At foot plant the belt is ${signed(beltNet)} in toward the pitcher. That is a lunge. Land the front foot while the belt is still closer to the middle, about 0 to +3 in.`
      : `At foot plant the belt is still ${signed(beltNet)} in. The body never got to the front side. After the gather, move forward into the landing.`);
  }

  if (metrics.torso_behind_front_leg === false) {
    items.push(`The belt was not behind the front foot when the swing started${gap == null ? "" : ` (${signed(gap)} in)`}. Let the front foot land first, and start the swing while the belt is still behind that front leg.`);
  }

  if (tilt != null && (tilt < 10 || tilt > 30)) {
    items.push(tilt < 10
      ? `Spine tilt is ${Math.round(tilt)}°. The upper body is too upright. Keep a little tilt toward the pitcher through contact, about 10° to 30°.`
      : `Spine tilt is ${Math.round(tilt)}°. The upper body is tipped too far. Stay in a smaller tilt, about 10° to 30°, and let the front leg hold you up.`);
  }

  if (braced != null && (braced < 160 || (planted != null && braced + 6 < planted))) {
    items.push(`The front leg is ${Math.round(braced)}° at contact. It is not catching the weight. Firm that front leg as the swing turns, toward about 160° to 175°, instead of letting it collapse.`);
  }

  if (ttc != null && (ttc < 0.14 || ttc > 0.18)) {
    if (ttc < 0.12) items.push(`Time to contact is ${ttc.toFixed(2)} s. That is usually the video frame rate, not a faster swing. Film in slow motion if you can.`);
    else if (ttc > 0.18) items.push(`Time to contact is ${ttc.toFixed(2)} s. The swing is taking long. After the front foot lands, start the turn sooner. A good time is 0.14 to 0.18 s.`);
    else items.push(`Time to contact is ${ttc.toFixed(2)} s, a little quick of the 0.14 to 0.18 s window. Let the front foot land before the swing rushes.`);
  }

  if (extension != null && extension < 0.9) {
    items.push(`The lead arm is ${Math.round(extension * 100)}% of its longest reach at contact. Keep that arm longer through the middle, at least about 90%.`);
  }

  return items;
}

function topic(question) {
  const text = question.toLowerCase();
  if (/load|gather|coil/.test(text)) return "load";
  if (/stride|step/.test(text)) return "stride";
  if (/head/.test(text)) return "head";
  if (/tilt|spine/.test(text)) return "tilt";
  if (/leg|brace|front side/.test(text)) return "leg";
  if (/time|contact|quick|slow swing/.test(text)) return "time";
  if (/extend|arm/.test(text)) return "extension";
  if (/behind|launch|lunge/.test(text)) return "launch";
  if (/fix|wrong|off|help|do|improve|better/.test(text)) return "all";
  return "all";
}

export function answer(metrics, question) {
  if (!metrics) return "Run a swing first. Then ask what to fix, and I will use those numbers.";
  const items = fixes(metrics);
  const kind = topic(question || "what can I do to fix those things");
  const keys = {
    load: /Load/,
    stride: /Stride/,
    head: /head/i,
    tilt: /tilt/i,
    leg: /front leg/i,
    time: /Time to contact/,
    extension: /lead arm/,
    launch: /belt was not behind|lunge|foot plant/,
  };
  const picked = kind === "all" ? items : items.filter((item) => keys[kind].test(item));
  if (!items.length) return "The numbers I can check are in the good range. Keep the same gather, step, and finish. Film another swing if you want to compare.";
  if (!picked.length) return `That part looks fine on this swing. The things to work on are: ${items.join(" ")}`;
  if (kind === "all") return `Here is what to work on from this swing. ${picked.join(" ")}`;
  return picked.join(" ");
}
