# R patchwork's legend placement, measured for the guides plan's M2 acceptance (docs/superpowers/plans/
# 2026-11-24-js-patchwork-guides.md, Task 8). patchwork (Thomas Lin Pedersen, MIT) and ggplot2 draw the plots;
# this script only reads their grob tree, with the reading rules of bench/r/parity.R.
# Usage: Rscript bench/r/legend-boxes.R
# Prints, per case, each plotting area and each guide (a legend or a colour bar) with its guide box and its
# rectangle in device px at 960 x 640 (96 dpi, y down).
script <- sub("^--file=", "", grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)[1])
source(file.path(dirname(script), "common.R"))

split_vp <- function(vp) strsplit(vp, "::", fixed = TRUE)[[1]]
rect_of <- function(parts) {
  upViewport(0)
  downViewport(do.call(vpPath, as.list(parts)), strict = TRUE)
  a <- deviceLoc(unit(0, "npc"), unit(0, "npc"))
  b <- deviceLoc(unit(1, "npc"), unit(1, "npc"))
  upViewport(0)
  px <- function(u) as.numeric(convertUnit(u, "inches")) * 96
  round(c(x0 = px(a$x), y0 = 640 - px(b$y), x1 = px(b$x), y1 = 640 - px(a$y)), 1)
}

pA <- ggplot(mtcars, aes(cyl, qsec, colour = as.factor(vs))) + geom_point() + labs(colour = "vs")
pB <- ggplot(mtcars, aes(wt, mpg, colour = as.factor(gear))) + geom_point() + labs(colour = "gear")
pC <- ggplot(mtcars, aes(hp, disp, colour = as.factor(am))) + geom_point() + labs(colour = "am")
# One plot with a discrete legend (cyl, as shape) and a colour bar (hp).
pLB <- ggplot(mtcars, aes(wt, mpg, colour = hp, shape = as.factor(cyl))) + geom_point() + labs(shape = "cyl")

cases <- list(
  "pA | pB" = pA | pB,
  "(pA | pB) collected" = (pA | pB) + plot_layout(guides = "collect"),
  "(pA | pA) collected" = (pA | pA) + plot_layout(guides = "collect"),
  "pA / pB" = pA / pB,
  "pLB | p1" = pLB | p1,
  "pA (legend at the bottom) | pB" = (pA + theme(legend.position = "bottom")) | pB,
  "(pA | ((pB | pC) keep)) collected" = (pA | ((pB | pC) + plot_layout(guides = "keep"))) + plot_layout(guides = "collect")
)
for (name in names(cases)) {
  draw(cases[[name]])
  ls <- grid.ls(viewports = TRUE, grobs = TRUE, print = FALSE, fullNames = FALSE)
  d <- data.frame(type = ls$type, name = ls$name, vp = ls$vpPath, stringsAsFactors = FALSE)
  d <- d[!duplicated(d), ]
  vps <- d[d$type == "vpListing", ]
  bg <- d[d$type != "vpListing" & grepl("^panel\\.background\\.\\.rect", d$name), ]
  cat(sprintf("\n== %s\n", name))
  for (i in seq_len(nrow(bg))) {
    r <- rect_of(split_vp(bg$vp[i])[-1])
    cat(sprintf("  panel %d: x %.1f-%.1f  y %.1f-%.1f\n", i, r["x0"], r["x1"], r["y0"], r["y1"]))
  }
  inBox <- grepl("::guide-box", vps$vp)
  guides <- vps[inBox & grepl("^guides\\.[0-9]", vps$name), ]
  guides <- guides[!duplicated(paste(guides$vp, guides$name)), ]
  for (i in seq_len(nrow(guides))) {
    parts <- c(split_vp(guides$vp[i])[-1], guides$name[i])
    box <- paste(parts[seq_len(max(grep("^guide-box", parts)))], collapse = "::")
    under <- paste(c("ROOT", parts), collapse = "::")
    kind <- if (any(grepl("^bar\\.", vps$name[startsWith(vps$vp, under)]))) "colour bar" else "legend"
    r <- rect_of(parts)
    cat(sprintf("  %-10s x %.1f-%.1f  y %.1f-%.1f  box %s\n", kind, r["x0"], r["x1"], r["y0"], r["y1"], sub(".*::", "", box)))
  }
  cat(sprintf("  guide boxes: %d\n", length(unique(vapply(seq_len(nrow(guides)), function(i) {
    parts <- c(split_vp(guides$vp[i])[-1], guides$name[i]); paste(parts[seq_len(max(grep("^guide-box", parts)))], collapse = "::")
  }, "")))))
  invisible(dev.off())
}
