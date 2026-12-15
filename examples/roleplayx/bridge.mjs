// Node 22+. Call from authenticated host routes after checking conversation ownership.
// Instantiate per tenant with a dedicated Observer owner and token.
export function observerBridge(token, base = "http://127.0.0.1:9101/v1/") {
  if (!token) throw Error("Missing Observer key");
  async function call(path, payload) {
    const raw = payload instanceof FormData;
    const res = await fetch(base + path, {
      method: payload ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        ...(raw ? {} : { "Content-Type": "application/json" }),
      },
      body: raw ? payload : JSON.stringify(payload),
      redirect: "error",
    });
    if (!res.ok) throw Error("Observer HTTP " + res.status);
    return res.json();
  }
  return async function conversation(conversationId) {
    if (!conversationId) throw Error("Missing conversationId");
    const { sessionId } = await call("sessions", {
      sourceSystem: "roleplayx",
      externalRunId: String(conversationId),
      title: "RoleplayX · " + conversationId,
    });
    const root = "sessions/" + sessionId + "/";
    return {
      sessionId,
      observations: (batch) => call(root + "observations", batch),
      utterance: (word) => call(root + "utterances", word),
      async recording(blob, consent) {
        if (consent !== true) throw Error("Recording consent required");
        const form = new FormData();
        form.append("authorized", "true");
        form.append("file", blob, "participant.webm");
        await call(root + "media", form);
        return call(root + "jobs", {});
      },
      preview: () => call(root + "observations"),
      async supplement(feedbackResult) {
        const preview = await call(root + "observations");
        if (!preview.approved) {
          const { observerSupplement, ...rest } = feedbackResult;
          return { ...rest, observerStatus: "pending" };
        }
        const { nonverbal, version, approvedAt } = preview;
        return {
          ...feedbackResult,
          observerStatus: "approved",
          observerSupplement: { sessionId, version, approvedAt, nonverbal },
        };
      },
    };
  };
}
