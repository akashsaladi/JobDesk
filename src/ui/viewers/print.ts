// Printing: the pages go into a print-only box (styled in styles.css), the system
// print dialog opens, and the box is removed once the dialog closes.
export async function printBox(box: HTMLElement) {
  box.classList.add("pdfr-print");
  document.body.appendChild(box);
  document.body.classList.add("printing-pdf");
  try {
    // Clean up after the dialog closes, whether print() waits for it or not.
    await new Promise<void>((done) => {
      window.addEventListener("afterprint", () => done(), { once: true });
      window.print();
      window.setTimeout(done, 10 * 60_000);
    });
  } finally {
    document.body.classList.remove("printing-pdf");
    box.remove();
  }
}

/** Prints just the picture, scaled to fit the page. */
export async function printImage(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  img.className = "fv-print-img";
  const box = document.createElement("div");
  box.appendChild(img);
  await printBox(box);
}
