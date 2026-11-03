"use client";

import { useState } from "react";
import { evidenceLocation } from "@/domain/evidence";
import styles from "./EvidenceLocation.module.css";

/**
 * Where evidence lives. A web address is a link. A file reference is text to copy, because browsers refuse to open
 * file:// from a web page, so a link would look right and do nothing.
 */
export function EvidenceLocation({ uri }: { uri: string | null }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const location = evidenceLocation(uri);
  if (location === null) return null;
  if (location.type === "web") {
    return (
      <a href={location.href} target="_blank" rel="noopener noreferrer">
        {location.href}
      </a>
    );
  }
  return (
    <span className={styles.path}>
      <code>{location.text}</code>{" "}
      <button
        type="button"
        className={styles.copy}
        onClick={() => {
          navigator.clipboard.writeText(location.text).then(
            () => setCopyState("copied"),
            () => setCopyState("failed"),
          );
        }}
      >
        {copyState === "copied" ? "Copied" : "Copy path"}
      </button>
      {copyState === "failed" ? <span role="alert"> Couldn&apos;t copy, so select the text instead.</span> : null}
    </span>
  );
}
