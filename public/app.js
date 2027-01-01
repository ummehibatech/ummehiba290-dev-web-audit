const $ = id => document.getElementById(id);
let auditId = "";
let paymentAddress = "";
let previousFocus = null;

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[char]));
}
function formatMetric(value, suffix = "") {
  return value === null || value === undefined || value === "" ? "N/A" : String(value) + suffix;
}
function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("text-red-300", error);
  $("status").classList.toggle("text-emerald-200", !error);
}
function showReport(data) {
  const metrics = data.metrics || {};
  const score = Number.isFinite(metrics.performance) ? Math.max(0, Math.min(100, metrics.performance)) : null;
  $("audited-url").textContent = data.url || "";
  $("speed-score").textContent = score === null ? "—" : String(score);
  $("speed-dial").style.setProperty("--score-angle", (score === null ? 0 : score * 3.6) + "deg");
  $("score-label").textContent = score === null ? "Score unavailable" : score >= 90 ? "Strong performance" : score >= 50 ? "Improvement opportunity" : "Significant performance gap";
  $("lost-value").textContent = "Not quantified";
  $("lost-note").textContent = "Traffic, conversion rate and average order value are needed for a defensible revenue estimate. No revenue figure has been invented.";
  const lcp = metrics.lcp;
  const cls = metrics.cls;
  let blocker = "No critical metric returned";
  let blockerNote = "The audit did not return enough latency data to identify a leading blocker.";
  if (lcp !== null && lcp !== undefined && (cls === null || cls === undefined || lcp >= 2.5)) {
    blocker = "LCP · " + lcp + " s";
    blockerNote = lcp > 4 ? "Largest contentful paint is very slow; investigate server response, render-blocking resources and the hero asset." : lcp > 2.5 ? "Largest contentful paint needs improvement; inspect server response and critical rendering resources." : "Largest contentful paint is within the recommended target.";
  } else if (cls !== null && cls !== undefined && cls > 0.1) {
    blocker = "CLS · " + cls;
    blockerNote = "Layout instability is above the recommended threshold. Review image dimensions, injected content and font loading.";
  } else if (lcp !== null && lcp !== undefined) {
    blocker = "LCP · " + lcp + " s";
    blockerNote = "Largest contentful paint. Review alongside interaction and layout metrics.";
  }
  $("blocker-value").textContent = blocker;
  $("blocker-note").textContent = blockerNote;
  $("summary").textContent = data.analysis?.summary || "The measured audit is complete. Review the available findings below.";
  $("findings").replaceChildren();
  (data.analysis?.findings || []).forEach(item => {
    const card = document.createElement("div");
    card.className = "rounded-xl border border-white/10 bg-white/[.025] p-4";
    const heading = document.createElement("div");
    heading.className = "flex flex-wrap items-center justify-between gap-2 text-sm font-semibold";
    const name = document.createElement("span");
    name.textContent = item.title || "Performance observation";
    const priority = document.createElement("span");
    priority.className = "text-[10px] uppercase tracking-wider text-emerald-200";
    priority.textContent = item.priority || "Review";
    const description = document.createElement("p");
    description.className = "text-xs text-zinc-400 leading-6 mt-2";
    description.textContent = item.explanation || "";
    heading.append(name, priority);
    card.append(heading, description);
    $("findings").append(card);
  });
  $("vitals").replaceChildren();
  [["LCP", formatMetric(metrics.lcp, " s")], ["INP", formatMetric(metrics.inp, " ms")], ["CLS", formatMetric(metrics.cls)]].forEach(([label, value]) => {
    const cell = document.createElement("div");
    cell.className = "rounded-lg bg-black/20 p-3";
    const small = document.createElement("p");
    small.className = "text-[10px] text-zinc-500";
    small.textContent = label;
    const strong = document.createElement("p");
    strong.className = "text-sm font-bold mt-1";
    strong.textContent = value;
    cell.append(small, strong);
    $("vitals").append(cell);
  });
  previousFocus = document.activeElement;
  $("report-modal").classList.add("open");
  $("close-report").focus();
}
function closeReport() {
  $("report-modal").classList.remove("open");
  if (previousFocus) previousFocus.focus();
}
$("close-report").addEventListener("click", closeReport);
$("report-modal").addEventListener("click", event => {
  if (event.target === $("report-modal")) closeReport();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && $("report-modal").classList.contains("open")) closeReport();
});

$("audit-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("audit-submit");
  button.disabled = true;
  button.textContent = "Assessing your website…";
  setStatus("Measuring mobile performance and Core Web Vitals. This may take up to a minute.");
  try {
    const response = await fetch("/api/audit", {
      method: "POST",
      headers: {"content-type":"application/json"},
      body: JSON.stringify({
        url: $("url").value.trim(),
        name: $("contact-name").value.trim(),
        email: $("contact-email").value.trim(),
        marketingConsent: $("marketing-consent").checked
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "The assessment could not be completed.");
    auditId = data.auditId || "";
    showReport(data);
    setStatus("Assessment complete. Your executive diagnostic is ready.");
  } catch (error) {
    setStatus(error.message || "Something went wrong. Please try again.", true);
  } finally {
    button.disabled = false;
    button.innerHTML = 'Run Executive Performance Audit <span aria-hidden="true">→</span>';
  }
});

$("details").addEventListener("click", async () => {
  const button = $("details");
  button.disabled = true;
  button.textContent = "Retrieving payment details…";
  try {
    const response = await fetch("/api/payment/details");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Payment details are unavailable.");
    paymentAddress = data.address || "";
    const container = $("payment");
    container.replaceChildren();
    const description = document.createElement("p");
    description.className = "leading-5";
    description.textContent = data.paymentLabel + " — " + data.amount + " USDT";
    const network = document.createElement("p");
    network.className = "text-[10px] text-zinc-500";
    network.textContent = data.network + " · " + data.token;
    const image = document.createElement("img");
    image.src = data.qrUrl;
    image.alt = "BEP-20 USDT payment QR code";
    image.className = "w-40 h-40 bg-white p-2 rounded-xl mx-auto";
    const address = document.createElement("p");
    address.className = "break-all text-[10px] leading-5 text-zinc-400";
    address.textContent = paymentAddress;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "w-full border border-white/15 rounded-lg p-3 hover:bg-white/5 text-xs";
    copy.textContent = "Copy wallet address";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(paymentAddress);
        copy.textContent = "Address copied";
      } catch {
        copy.textContent = "Copy unavailable — select the address above";
      }
    });
    container.append(description, network, image, address, copy);
  } catch (error) {
    $("pay-status").textContent = error.message || "Payment details unavailable.";
  } finally {
    button.disabled = false;
    button.textContent = "Refresh secure payment details";
  }
});

$("verify").addEventListener("click", async () => {
  const hash = $("tx").value.trim();
  if (!auditId) {
    $("pay-status").textContent = "Run an audit before submitting a payment transaction.";
    return;
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) {
    $("pay-status").textContent = "Enter a valid BSC transaction hash.";
    return;
  }
  const button = $("verify");
  button.disabled = true;
  $("pay-status").textContent = "Checking the BSC transaction and confirmations…";
  try {
    const response = await fetch("/api/verify-payment", {
      method: "POST",
      headers: {"content-type":"application/json"},
      body: JSON.stringify({auditId, txHash:hash})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Payment verification failed.");
    $("pay-status").textContent = data.status === "confirmed"
      ? "Payment confirmed. Your package is ready" + (data.delivery === "emailed" ? " and has also been emailed." : ".")
      : (data.message || "Transaction is awaiting sufficient confirmations.");
    if (data.status === "confirmed" && data.downloadUrl) {
      const download = $("download-package");
      download.href = data.downloadUrl;
      download.hidden = false;
    }
    if (data.package) {
      const packageText = document.createElement("pre");
      packageText.className = "mt-3 whitespace-pre-wrap break-words text-[11px] leading-5 text-zinc-300 max-h-64 overflow-auto";
      packageText.textContent = data.package;
      $("pay-status").append(packageText);
    }
  } catch (error) {
    $("pay-status").textContent = error.message || "Payment verification failed.";
  } finally {
    button.disabled = false;
  }
});


// Senior Engineering Advisory Terminal
const advisoryForm = $("advisory-form");
if (advisoryForm) {
  const questionField = $("advisory-question");
  const submitButton = $("advisory-submit");
  const status = $("advisory-status");
  const answer = $("advisory-answer");
  const count = $("advisory-count");
  questionField.addEventListener("input", () => {
    count.textContent = questionField.value.length + " / 500";
  });
  document.querySelectorAll(".advisory-prompt").forEach(chip => {
    chip.addEventListener("click", () => {
      questionField.value = chip.textContent.trim();
      count.textContent = questionField.value.length + " / 500";
      questionField.focus();
    });
  });
  advisoryForm.addEventListener("submit", async event => {
    event.preventDefault();
    const question = questionField.value.trim();
    if (!question || question.length > 500) {
      status.textContent = "Enter a question between 1 and 500 characters.";
      answer.textContent = "_";
      return;
    }
    submitButton.disabled = true;
    submitButton.textContent = "Consulting senior advisory…";
    status.textContent = "Processing technical inquiry · awaiting response";
    answer.textContent = "Analysing architecture, performance constraints and engineering options…";
    answer.classList.add("opacity-70");
    try {
      const response = await fetch("/api/ask-advisory", {
        method: "POST",
        headers: {"content-type":"application/json"},
        body: JSON.stringify({question})
      });
      const data = await response.json();
      if (!response.ok || data.success !== true || typeof data.answer !== "string") {
        throw new Error(data.error || "Advisory service is temporarily unavailable.");
      }
      answer.textContent = data.answer;
      status.textContent = "Response received · advisory channel online";
    } catch (error) {
      answer.textContent = "The advisory channel could not complete this request. Please retry shortly.";
      status.textContent = error.message || "Connection interrupted.";
    } finally {
      answer.classList.remove("opacity-70");
      submitButton.disabled = false;
      submitButton.textContent = "Inquire Senior Advisory →";
    }
  });
}
