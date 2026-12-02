/** Controls account settings, including profile picture and handedness preferences. */
import { loadNavbar } from "./navbar.js";
import * as Cache from "./cache.js";
import * as Database from "./database.js";
import * as Popups from "./popups.js";
import { addPfpToContainer } from "./data_handling.js";

const TEXT_SELECTABLE_INPUT_TYPES = new Set(["text", "search", "url", "tel", "email", "password"]);

const cancelDisplayNameButton = document.getElementById("cancel-display-name");
const saveDisplayNameButton = document.getElementById("save-display-name");
const displayNameField = document.getElementById("display-name-field");

let initialDisplayName = document.getElementById("display-name-field").value;

const leftHandOverlay = document.getElementById("left-hand-overlay");
const bothHandsOverlay = document.getElementById("both-hands-overlay");
const rightHandOverlay = document.getElementById("right-hand-overlay");
const leftHandUnderlay = document.getElementById("left-hand");
const bothHandsUnderlay = document.getElementById("both-hands");
const rightHandUnderlay = document.getElementById("right-hand");
const selection = document.getElementById("mainhand-selection");

document.addEventListener("keydown", (event) => {
    if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey
        || event.key.toLowerCase() !== "a" || event.isComposing) return;

    const field = event.target;
    const isTextArea = field instanceof HTMLTextAreaElement;
    const isTextInput = field instanceof HTMLInputElement
        && TEXT_SELECTABLE_INPUT_TYPES.has(field.type);
    if (!isTextArea && !isTextInput) return;

    event.preventDefault();
    field.select();
});

var mainhand = Database.getCachedMainhand();

leftHandOverlay.addEventListener("click", () => {setMainhandSelection("left");})
bothHandsOverlay.addEventListener("click", () => {setMainhandSelection("both");})
rightHandOverlay.addEventListener("click", () => {setMainhandSelection("right");})
leftHandUnderlay.addEventListener("click", () => {setMainhandSelection("left");})
bothHandsUnderlay.addEventListener("click", () => {setMainhandSelection("both");})
rightHandUnderlay.addEventListener("click", () => {setMainhandSelection("right");})

displayNameField.addEventListener("input", () => {
    if (displayNameField.value != initialDisplayName) {
        saveDisplayNameButton.disabled = false;
    }
    else {
        saveDisplayNameButton.disabled = true;
    }
});
cancelDisplayNameButton.addEventListener("click", () => {cancelDisplayName()});
saveDisplayNameButton.addEventListener("click", () => {saveDisplayName()});

loadNavbar();
loadAccountInfoToFields();
setShowFullDisplayName();

export async function loadAccountInfoToFields() {
    const pfpFieldPictureContainer = document.getElementById("pfp-field-picture-container");
    addPfpToContainer("pfp-field-picture-container", "/icons/default_pfp.png");

    const username = await Database.getCachedUsername();
    const usernameField = document.getElementById("username-field");
    usernameField.setAttribute("translate", "no");
    usernameField.replaceChildren();
    const at = document.createElement("span");
    at.textContent = "@";
    usernameField.append(at, document.createTextNode(username ?? ""));

    const displayNameField = document.getElementById("display-name-field");
    const displayName = await Database.getCachedDisplayNameBlank();
    if (displayName != null) displayNameField.value = displayName;
    initialDisplayName = displayNameField.value;

    await setMainhandSelection(mainhand);
}

export async function setMainhandSelection(setMainhand = "both") {
    mainhand = await setMainhand;
    if (mainhand == "left") {
        selection.style.left = "var(--left-hand-left)";
        leftHandOverlay.style.left = "0rem";
        bothHandsOverlay.style.left = "calc(var(--both-hands-left) - var(--left-hand-left))";
        rightHandOverlay.style.left = "calc(var(--right-hand-left) - var(--left-hand-left))";
    }
    else if (mainhand == "both") {
        selection.style.left = "var(--both-hands-left)";
        leftHandOverlay.style.left = "calc(var(--left-hand-left) - var(--both-hands-left))";
        bothHandsOverlay.style.left = "0rem";
        rightHandOverlay.style.left = "calc(var(--right-hand-left) - var(--both-hands-left))";
    }
    else if (mainhand == "right") {
        selection.style.left = "var(--right-hand-left)";
        leftHandOverlay.style.left = "calc(var(--left-hand-left) - var(--right-hand-left))";
        bothHandsOverlay.style.left = "calc(var(--both-hands-left) - var(--right-hand-left))";
        rightHandOverlay.style.left = "0rem";
    }

    Cache.setMainhand(mainhand);
}

export function setShowFullDisplayName() {
    const displayNameFullToggle = document.getElementById("display-name-full-toggle");
    displayNameFullToggle.checked = Cache.getShowFullDisplayName();

    var displayNameFull = true;
    displayNameFullToggle.addEventListener("change", () => {
        displayNameFull = displayNameFullToggle.checked;
        Cache.setShowFullDisplayName(displayNameFull);
    });
}

export async function saveDisplayName() {
    const field = document.getElementById("display-name-field");
    const newDisplayName = field.value;

    const success = await Database.setDisplayName(newDisplayName);

    if (success === true) {
        Cache.setDisplayName(newDisplayName);
        saveDisplayNameButton.disabled = true;
        initialDisplayName = newDisplayName;
        Popups.showMiniPopup(`Successfully set display name to ${newDisplayName}`);
    }
}

export async function cancelDisplayName() {
    const field = document.getElementById("display-name-field");
    const displayName = await Database.getCachedDisplayNameBlank();
    field.value = displayName
    saveDisplayNameButton.disabled = true;
}
