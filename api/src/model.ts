// Optional private Ollama endpoint. No raw query, patient data or identifiers
// leave this process. Only a server-defined vocabulary and candidate labels.
export async function chooseRoute(keywords: string[], labels: string[]) {
  const origin = process.env.OLLAMA_URL,
    model = process.env.OLLAMA_MODEL;
  if (!origin || !model || labels.length < 2) return 0;
  try {
    const res = await fetch(new URL("/api/chat", origin), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(2200),
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        options: { temperature: 0, num_predict: 32 },
        messages: [
          {
            role: "system",
            content:
              'Choose the closest navigation label to the supplied keywords. Return JSON {"index":0} with a zero-based integer index only.',
          },
          { role: "user", content: JSON.stringify({ keywords, labels }) },
        ],
      }),
    });
    if (!res.ok) return 0;
    const choice = JSON.parse(
      ((await res.json()) as any).message.content,
    ).index;
    return Number.isInteger(choice) && choice >= 0 && choice < labels.length
      ? choice
      : 0;
  } catch {
    return 0;
  }
}
