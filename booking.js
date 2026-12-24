(() => {
  const page = document.querySelector("[data-booking-api-base]");
  const status = document.querySelector("#booking-system-status");
  const flightList = document.querySelector("#published-flight-list");
  const confirmationForm = document.querySelector("#booking-confirmation-form");
  const confirmationFeedback = document.querySelector("#confirmation-feedback");
  const boardingPass = document.querySelector("#boarding-pass");
  if (!page || !status || !flightList || !confirmationForm || !confirmationFeedback || !boardingPass) return;

  const apiBase = (page.dataset.bookingApiBase || window.UNITED_BOOKING_API_BASE || "").trim();
  const confirmationButton = confirmationForm.querySelector('button[type="submit"]');
  const apiTokenKey = "ua-ptfs.discord.access-token";

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function accessToken() {
    return localStorage.getItem(apiTokenKey) || sessionStorage.getItem(apiTokenKey);
  }

  function formatDate(value) {
    const date = new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00Z` : value);
    if (!Number.isFinite(date.getTime())) return "Time to be announced";
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date) + " UTC";
  }

  function makeFlightCard(flight) {
    const card = document.createElement("article");
    card.className = "published-flight-card";

    const route = document.createElement("div");
    route.className = "published-flight-route";
    const flightNumber = document.createElement("span");
    flightNumber.className = "published-flight-callsign";
    flightNumber.textContent = flight.flightNumber;
    const airports = document.createElement("strong");
    airports.textContent = `${flight.departureIcao} → ${flight.arrivalIcao}`;
    route.append(flightNumber, airports);

    const details = document.createElement("div");
    details.className = "published-flight-details";
    const detailLines = [
      `Flight time: ${formatDate(flight.flightAt)}`,
      `Boarding: ${flight.boardingTime} UTC`,
      `Duration: ${flight.flightDuration}`,
      `Aircraft: ${flight.aircraftType}`,
      `Game: ${flight.game}`,
      flight.notes ? `Notes: ${flight.notes}` : "",
    ].filter(Boolean);
    for (const line of detailLines) {
      const detail = document.createElement("span");
      detail.textContent = line;
      details.append(detail);
    }

    const bookButton = document.createElement("button");
    bookButton.className = "button button-blue published-flight-book";
    bookButton.type = "button";
    bookButton.textContent = "Book this flight";
    bookButton.disabled = !apiBase;
    const feedback = document.createElement("p");
    feedback.className = "published-flight-feedback";
    feedback.setAttribute("role", "status");
    feedback.setAttribute("aria-live", "polite");
    bookButton.addEventListener("click", () => bookFlight(flight.publicId, flight.flightNumber, bookButton, feedback));

    card.append(route, details, bookButton, feedback);
    return card;
  }

  async function apiRequest(path, options = {}) {
    const { authenticated = false, ...requestOptions } = options;
    const headers = new Headers(requestOptions.headers || {});
    if (requestOptions.body) headers.set("Content-Type", "application/json");
    const token = accessToken();
    if (token && authenticated) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetch(new URL(path, `${apiBase}/`), {
      ...requestOptions,
      headers,
    });

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("Your Discord sign-in may have expired. Sign in again and retry.");
      }
      if (response.status === 403) {
        throw new Error(result?.error || "The booking API rejected this request. Check your account permissions.");
      }
      throw new Error(result?.error || `The booking service returned an error (${response.status}). Please try again later.`);
    }

    return result;
  }

  async function loadPublishedFlights() {
    flightList.replaceChildren();
    const loading = document.createElement("p");
    loading.className = "booking-loading";
    loading.textContent = "Loading published flights…";
    flightList.append(loading);

    try {
      const result = await apiRequest("/api/flights");
      if (!result || !Array.isArray(result.flights)) {
        throw new Error("The booking service returned an unexpected flights response.");
      }

      const publishedFlights = result.flights.filter((flight) =>
        flight &&
        typeof flight.publicId === "string" &&
        flight.status === "published" &&
        typeof flight.flightNumber === "string" &&
        typeof flight.departureIcao === "string" &&
        typeof flight.arrivalIcao === "string" &&
        typeof flight.flightAt === "string" &&
        typeof flight.flightDuration === "string" &&
        typeof flight.boardingTime === "string" &&
        typeof flight.aircraftType === "string" &&
        ["PTFS", "Project Flight"].includes(flight.game)
      );

      flightList.replaceChildren();
      if (!publishedFlights.length) {
        const empty = document.createElement("div");
        empty.className = "booking-empty-state";
        const title = document.createElement("h3");
        title.textContent = "No published flights to show yet";
        const description = document.createElement("p");
        description.textContent = "Flights appear here after operations creates and publishes them.";
        empty.append(title, description);
        flightList.append(empty);
        setStatus("Booking service connected. There are no upcoming flights available yet.");
        return;
      }

      for (const flight of publishedFlights) flightList.append(makeFlightCard(flight));
      setStatus("Select a flight to receive a booking confirmation code in your Discord DMs.");
    } catch (error) {
      flightList.replaceChildren();
      setStatus(error instanceof Error ? error.message : "Could not load published flights.", true);
    }
  }

  async function bookFlight(publicId, flightNumber, button, feedback) {
    if (!accessToken()) {
      const message = "Sign in with Discord using the button at the top of the page before booking.";
      feedback.textContent = message;
      feedback.classList.add("is-error");
      setStatus(message, true);
      return;
    }

    button.disabled = true;
    button.textContent = "Requesting booking…";
    feedback.textContent = "Requesting your booking confirmation code…";
    feedback.classList.remove("is-error");
    try {
      const result = await apiRequest("/api/bookings", {
        method: "POST",
        authenticated: true,
        body: JSON.stringify({ publicId }),
      });
      button.textContent = "Check your Discord DMs";
      const message = result?.message || `A confirmation code for ${flightNumber} was sent to your Discord DMs.`;
      feedback.textContent = message;
      setStatus(message);
      confirmationForm.querySelector('[name="confirmationCode"]').focus();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not submit your booking.";
      feedback.textContent = message;
      feedback.classList.add("is-error");
      setStatus(message, true);
      button.disabled = false;
      button.textContent = "Book this flight";
    }
  }

  function showBoardingPass(pass) {
    boardingPass.replaceChildren();
    const heading = document.createElement("h3");
    heading.textContent = "Booking confirmed";
    const reference = document.createElement("p");
    reference.textContent = `Confirmation reference: ${pass.reference}`;
    const details = document.createElement("p");
    details.textContent = [
      `Passenger: ${pass.passenger}`,
      `Flight: ${pass.flightNumber}`,
      `Route: ${pass.departure} → ${pass.arrival}`,
      `Flight time: ${formatDate(pass.flightAt)}`,
      `Boarding: ${pass.boardingTime} UTC`,
      `Duration: ${pass.flightDuration}`,
      `Aircraft: ${pass.aircraft}`,
      `Game: ${pass.game}`,
    ].join(" • ");
    boardingPass.append(heading, reference, details);
    boardingPass.hidden = false;
  }

  confirmationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!accessToken()) {
      const message = "Sign in with Discord using the button at the top of the page before confirming your booking.";
      confirmationFeedback.textContent = message;
      confirmationFeedback.classList.add("is-error");
      setStatus(message, true);
      return;
    }

    const code = String(new FormData(confirmationForm).get("confirmationCode")).trim();
    confirmationButton.disabled = true;
    confirmationButton.textContent = "Confirming booking…";
    confirmationFeedback.textContent = "Checking your confirmation code…";
    confirmationFeedback.classList.remove("is-error");
    setStatus("Confirming your booking…");
    try {
      const result = await apiRequest("/api/bookings/confirm", {
        method: "POST",
        authenticated: true,
        body: JSON.stringify({ code }),
      });
      if (!result?.boardingPass) throw new Error("The booking service returned an invalid boarding pass.");
      showBoardingPass(result.boardingPass);
      confirmationForm.reset();
      const message = result.discordDmSent === false
        ? "Booking confirmed. Your boarding pass is shown below; I couldn't DM a copy."
        : "Booking confirmed. Your boarding pass is shown below and was also sent to your Discord DMs.";
      confirmationFeedback.textContent = message;
      setStatus(message);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not confirm your booking.";
      confirmationFeedback.textContent = message;
      confirmationFeedback.classList.add("is-error");
      setStatus(message, true);
    } finally {
      confirmationButton.disabled = !apiBase;
      confirmationButton.textContent = "Confirm booking";
    }
  });

  if (!apiBase) {
    confirmationButton.disabled = true;
    setStatus("The booking service is not configured yet. Ask operations to connect the booking API.");
    return;
  }

  let parsedApiBase;
  try {
    parsedApiBase = new URL(apiBase);
  } catch {
    setStatus("The booking API address is not configured correctly.", true);
    confirmationButton.disabled = true;
    return;
  }

  if (parsedApiBase.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsedApiBase.hostname)) {
    setStatus("The booking API must use HTTPS.", true);
    confirmationButton.disabled = true;
    return;
  }

  setStatus("Connecting to the booking service…");
  confirmationButton.disabled = false;
  loadPublishedFlights();
})();
