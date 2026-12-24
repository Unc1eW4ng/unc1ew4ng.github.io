"use strict";

function bindChoices(group, reset) {
  group.hidden = false;
  const buttons = group.querySelectorAll("button");
  function select(choice) {
    for (const button of buttons) {
      const selected = button === choice;
      button.setAttribute("aria-pressed", String(selected));
      document.getElementById(button.getAttribute("aria-controls")).hidden = !selected;
    }
  }
  group.addEventListener("click", event => {
    const choice = event.target.closest("button");
    if (!choice) return;
    select(reset && choice.getAttribute("aria-pressed") === "true" ? reset : choice);
  });
  if (reset) group.addEventListener("keydown", event => {
    if (event.key === "Escape") select(reset);
  });
}
bindChoices(document.querySelector(".examples"));
bindChoices(document.querySelector(".pipeline"), document.querySelector(".feedback button"));

const viewer = document.querySelector(".figure-viewer");
const figureLink = document.querySelector(".figure-link");
const sheet = viewer.querySelector(".figure-sheet");
const zoom = viewer.querySelector(".zoom");

function resizeFigure(enlarge, position = .5) {
  sheet.classList.toggle("zoomed", enlarge);
  zoom.textContent = enlarge ? "Fit to screen" : "Zoom in";
  sheet.scrollLeft = position * sheet.scrollWidth - sheet.clientWidth / 2;
  sheet.scrollTop = 0;
}

figureLink.addEventListener("click", event => {
  if (!viewer.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (!sheet.firstChild) {
    const figure = figureLink.querySelector("figure").cloneNode(true);
    figure.querySelector("img").loading = "eager";
    sheet.append(figure);
  }
  viewer.showModal();
  resizeFigure(sheet.clientWidth < 720, 0);
});
zoom.addEventListener("click", () => resizeFigure(!sheet.classList.contains("zoomed")));
sheet.addEventListener("click", event => {
  if (event.target.tagName === "IMG") {
    resizeFigure(!sheet.classList.contains("zoomed"), event.offsetX / event.target.clientWidth);
  }
});
viewer.addEventListener("click", event => {
  if (event.target !== viewer) return;
  const rect = viewer.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) viewer.close();
});
