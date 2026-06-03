// =============================================
// Global Weather App - Main JavaScript
// =============================================
// APIs used (both free, no API key needed):
//   1. CountriesNow  – country / state / city data
//   2. Open-Meteo    – weather forecast + geocoding
// =============================================

// ---------- API Endpoints ----------
const COUNTRIES_API = "https://countriesnow.space/api/v0.1/countries/states";
const CITIES_API    = "https://countriesnow.space/api/v0.1/countries/state/cities";
const GEOCODE_API   = "https://geocoding-api.open-meteo.com/v1/search";
const WEATHER_API   = "https://api.open-meteo.com/v1/forecast";

// ---------- DOM Elements ----------
const countrySelect = document.getElementById("country-select");
const stateSelect   = document.getElementById("state-select");
const citySelect    = document.getElementById("city-select");
const searchBtn     = document.getElementById("search-btn");
const loadingDiv    = document.getElementById("loading");
const errorDiv      = document.getElementById("error-message");
const errorText     = document.getElementById("error-text");
const weatherCard   = document.getElementById("weather-card");
const dateTimeEl    = document.getElementById("current-date-time");

// Holds the full countries + states response so we don't re-fetch
let countriesData = [];

// =============================================
//  INITIALISATION
// =============================================

document.addEventListener("DOMContentLoaded", function () {
    updateDateTime();
    setInterval(updateDateTime, 60000); // refresh clock every minute

    loadCountries();
    setupEventListeners();
});

// ---------- Show current date & time in the header ----------
function updateDateTime() {
    var now = new Date();
    var options = {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    };
    dateTimeEl.textContent = now.toLocaleDateString("en-US", options);
}

// ---------- Wire up event listeners ----------
function setupEventListeners() {
    countrySelect.addEventListener("change", handleCountryChange);
    stateSelect.addEventListener("change", handleStateChange);
    citySelect.addEventListener("change", handleCityChange);
    searchBtn.addEventListener("click", handleSearch);
}

// =============================================
//  LOAD COUNTRIES
// =============================================

async function loadCountries() {
    try {
        var response = await fetch(COUNTRIES_API);
        var data = await response.json();

        if (data.error === false && data.data) {
            countriesData = data.data;

            // Sort alphabetically
            countriesData.sort(function (a, b) {
                return a.name.localeCompare(b.name);
            });

            // Populate the country dropdown
            countriesData.forEach(function (country) {
                var option = document.createElement("option");
                option.value = country.name;
                option.textContent = country.name;
                countrySelect.appendChild(option);
            });

            // If there is a saved search, restore it
            restoreLastSearch();
        } else {
            showError("Failed to load countries. Please refresh the page.");
        }
    } catch (err) {
        console.error("Error loading countries:", err);
        showError("Network error — could not load countries.");
    }
}

// =============================================
//  DROPDOWN HANDLERS
// =============================================

// --- Country changed ---
function handleCountryChange() {
    var selectedCountry = countrySelect.value;

    // Reset downstream dropdowns
    resetDropdown(stateSelect, "-- Select State --");
    resetDropdown(citySelect, "-- Select City --");
    citySelect.disabled = true;
    searchBtn.disabled = true;
    hideWeatherCard();
    hideError();

    if (!selectedCountry) {
        stateSelect.disabled = true;
        return;
    }

    // Find the country object we already fetched
    var countryObj = countriesData.find(function (c) {
        return c.name === selectedCountry;
    });

    if (countryObj && countryObj.states && countryObj.states.length > 0) {
        // Sort states alphabetically and populate
        var sorted = countryObj.states.slice().sort(function (a, b) {
            return a.name.localeCompare(b.name);
        });

        sorted.forEach(function (st) {
            var option = document.createElement("option");
            option.value = st.name;
            option.textContent = st.name;
            stateSelect.appendChild(option);
        });

        stateSelect.disabled = false;
    } else {
        // Country has no states listed — let user search directly
        var opt = document.createElement("option");
        opt.value = "_none_";
        opt.textContent = "(no states available)";
        stateSelect.appendChild(opt);
        stateSelect.value = "_none_";
        stateSelect.disabled = true;

        // Enable search with just the country name
        searchBtn.disabled = false;
    }
}

// --- State changed ---
async function handleStateChange() {
    var selectedCountry = countrySelect.value;
    var selectedState = stateSelect.value;

    resetDropdown(citySelect, "-- Select City --");
    searchBtn.disabled = true;
    hideWeatherCard();
    hideError();

    if (!selectedState) {
        citySelect.disabled = true;
        return;
    }

    // Fetch cities from CountriesNow
    try {
        var response = await fetch(CITIES_API, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                country: selectedCountry,
                state: selectedState
            })
        });

        var data = await response.json();

        if (data.error === false && data.data && data.data.length > 0) {
            var cities = data.data.slice().sort();

            cities.forEach(function (city) {
                var option = document.createElement("option");
                option.value = city;
                option.textContent = city;
                citySelect.appendChild(option);
            });

            citySelect.disabled = false;
        } else {
            // No cities returned — use state name as fallback
            var fallback = document.createElement("option");
            fallback.value = selectedState;
            fallback.textContent = selectedState + " (search as city)";
            citySelect.appendChild(fallback);
            citySelect.disabled = false;
        }
    } catch (err) {
        console.error("Error loading cities:", err);
        showError("Could not load cities. Please try again.");
    }
}

// --- City changed ---
function handleCityChange() {
    searchBtn.disabled = !citySelect.value;
}

// =============================================
//  SEARCH / WEATHER FETCH
// =============================================

async function handleSearch() {
    var country = countrySelect.value;
    var state = stateSelect.value;
    var city = citySelect.value;

    if (!country) {
        showError("Please select a country first.");
        return;
    }

    // Decide what location string to geocode
    var searchQuery = city || state || country;
    // Clean up fallback markers
    if (searchQuery === "_none_") searchQuery = country;

    showLoading();
    hideError();
    hideWeatherCard();

    try {
        // --- Step 1: Geocode the place name ---
        var geoUrl = GEOCODE_API + "?name=" + encodeURIComponent(searchQuery) + "&count=5&language=en";
        var geoRes = await fetch(geoUrl);
        var geoData = await geoRes.json();

        if (!geoData.results || geoData.results.length === 0) {
            hideLoading();
            showError("Location not found. Try selecting a different city.");
            return;
        }

        var place = geoData.results[0];
        var lat = place.latitude;
        var lon = place.longitude;

        // --- Step 2: Fetch weather from Open-Meteo ---
        var weatherUrl = WEATHER_API
            + "?latitude=" + lat
            + "&longitude=" + lon
            + "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,is_day"
            + "&daily=sunrise,sunset"
            + "&timezone=auto";

        var weatherRes = await fetch(weatherUrl);
        var weatherData = await weatherRes.json();

        if (!weatherData.current) {
            hideLoading();
            showError("Weather data is unavailable for this location.");
            return;
        }

        // --- Step 3: Display the weather ---
        displayWeather(weatherData, searchQuery, country);

        // --- Step 4: Remember this search ---
        saveLastSearch(country, state, city);

        hideLoading();
    } catch (err) {
        console.error("Weather fetch error:", err);
        hideLoading();
        showError("Network error. Please check your connection and try again.");
    }
}

// =============================================
//  DISPLAY WEATHER
// =============================================

function displayWeather(data, placeName, countryName) {
    var current = data.current;
    var daily = data.daily;

    // Place & country
    document.getElementById("weather-place").textContent = placeName;
    document.getElementById("weather-country").textContent = countryName;

    // Temperature
    document.getElementById("weather-temp").textContent = Math.round(current.temperature_2m) + "°C";

    // Weather condition (icon + text from WMO code)
    var info = getWeatherInfo(current.weather_code);
    document.getElementById("weather-icon").textContent = info.icon;
    document.getElementById("weather-condition").textContent = info.description;

    // Details
    document.getElementById("feels-like").textContent = Math.round(current.apparent_temperature) + "°C";
    document.getElementById("humidity").textContent = current.relative_humidity_2m + "%";
    document.getElementById("wind-speed").textContent = current.wind_speed_10m + " km/h";

    // Sunrise & sunset (today)
    if (daily.sunrise && daily.sunrise[0]) {
        document.getElementById("sunrise").textContent = formatTime(daily.sunrise[0]);
    }
    if (daily.sunset && daily.sunset[0]) {
        document.getElementById("sunset").textContent = formatTime(daily.sunset[0]);
    }

    // Last updated
    document.getElementById("last-updated").textContent = formatTime(current.time);

    // Dynamic background
    updateBackground(current.weather_code, current.is_day);

    // Show the card
    weatherCard.classList.remove("hidden");
}

// =============================================
//  WMO WEATHER CODE → ICON & DESCRIPTION
// =============================================

function getWeatherInfo(code) {
    // WMO Weather interpretation codes
    // https://open-meteo.com/en/docs#weathervariables
    var map = {
        0:  { icon: "☀️",  description: "Clear sky" },
        1:  { icon: "🌤️", description: "Mainly clear" },
        2:  { icon: "⛅",  description: "Partly cloudy" },
        3:  { icon: "☁️",  description: "Overcast" },
        45: { icon: "🌫️", description: "Fog" },
        48: { icon: "🌫️", description: "Depositing rime fog" },
        51: { icon: "🌦️", description: "Light drizzle" },
        53: { icon: "🌦️", description: "Moderate drizzle" },
        55: { icon: "🌦️", description: "Dense drizzle" },
        56: { icon: "🌧️", description: "Freezing drizzle (light)" },
        57: { icon: "🌧️", description: "Freezing drizzle (dense)" },
        61: { icon: "🌧️", description: "Slight rain" },
        63: { icon: "🌧️", description: "Moderate rain" },
        65: { icon: "🌧️", description: "Heavy rain" },
        66: { icon: "🌧️", description: "Freezing rain (light)" },
        67: { icon: "🌧️", description: "Freezing rain (heavy)" },
        71: { icon: "❄️",  description: "Slight snowfall" },
        73: { icon: "❄️",  description: "Moderate snowfall" },
        75: { icon: "❄️",  description: "Heavy snowfall" },
        77: { icon: "❄️",  description: "Snow grains" },
        80: { icon: "🌦️", description: "Slight rain showers" },
        81: { icon: "🌧️", description: "Moderate rain showers" },
        82: { icon: "🌧️", description: "Violent rain showers" },
        85: { icon: "🌨️", description: "Slight snow showers" },
        86: { icon: "🌨️", description: "Heavy snow showers" },
        95: { icon: "⛈️",  description: "Thunderstorm" },
        96: { icon: "⛈️",  description: "Thunderstorm with slight hail" },
        99: { icon: "⛈️",  description: "Thunderstorm with heavy hail" }
    };

    return map[code] || { icon: "🌡️", description: "Unknown (" + code + ")" };
}

// =============================================
//  DYNAMIC BACKGROUND
// =============================================

function updateBackground(weatherCode, isDay) {
    // Remove any existing weather class
    var classes = [
        "weather-sunny", "weather-cloudy", "weather-rainy",
        "weather-thunderstorm", "weather-snow", "weather-night"
    ];
    classes.forEach(function (cls) {
        document.body.classList.remove(cls);
    });

    // Night check first
    if (isDay === 0) {
        document.body.classList.add("weather-night");
        return;
    }

    // Map WMO codes to background categories
    if (weatherCode <= 1) {
        document.body.classList.add("weather-sunny");
    } else if (weatherCode <= 3 || weatherCode === 45 || weatherCode === 48) {
        document.body.classList.add("weather-cloudy");
    } else if (
        (weatherCode >= 51 && weatherCode <= 67) ||
        (weatherCode >= 80 && weatherCode <= 82)
    ) {
        document.body.classList.add("weather-rainy");
    } else if (weatherCode >= 95) {
        document.body.classList.add("weather-thunderstorm");
    } else if (
        (weatherCode >= 71 && weatherCode <= 77) ||
        weatherCode === 85 || weatherCode === 86
    ) {
        document.body.classList.add("weather-snow");
    }
}

// =============================================
//  HELPER FUNCTIONS
// =============================================

// Format an ISO time string to readable time (e.g. "6:30 AM")
function formatTime(isoString) {
    var date = new Date(isoString);
    return date.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    });
}

// Reset a <select> element to a single placeholder option
function resetDropdown(selectEl, placeholder) {
    selectEl.innerHTML = "";
    var opt = document.createElement("option");
    opt.value = "";
    opt.textContent = placeholder;
    selectEl.appendChild(opt);
}

// =============================================
//  UI STATE HELPERS
// =============================================

function showLoading() {
    loadingDiv.classList.remove("hidden");
}

function hideLoading() {
    loadingDiv.classList.add("hidden");
}

function showError(message) {
    errorText.textContent = message;
    errorDiv.classList.remove("hidden");
}

function hideError() {
    errorDiv.classList.add("hidden");
}

function hideWeatherCard() {
    weatherCard.classList.add("hidden");
}

// =============================================
//  LOCAL STORAGE – Remember Last Search
// =============================================

function saveLastSearch(country, state, city) {
    var searchData = {
        country: country,
        state: state,
        city: city
    };
    localStorage.setItem("weatherApp_lastSearch", JSON.stringify(searchData));
}

// Restore last search after countries are loaded
function restoreLastSearch() {
    var saved = localStorage.getItem("weatherApp_lastSearch");
    if (!saved) return;

    try {
        var data = JSON.parse(saved);

        if (data.country) {
            countrySelect.value = data.country;
            // Trigger country change to load states, then continue restoring
            handleCountryChange();

            if (data.state) {
                stateSelect.value = data.state;
                // Trigger state change to load cities, then set city
                handleStateChange().then(function () {
                    if (data.city) {
                        citySelect.value = data.city;
                        searchBtn.disabled = false;
                    }
                });
            }
        }
    } catch (err) {
        console.error("Could not restore last search:", err);
    }
}
