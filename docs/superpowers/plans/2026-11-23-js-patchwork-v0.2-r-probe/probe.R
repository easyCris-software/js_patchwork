# Reference probe for Task 21: the R reading rules of the observation vocabulary, run on real patchwork output.
# Proven 2026-11-23 on R 4.6.0, ggplot2 4.0.3, patchwork 1.3.2, ragg 1.5.2 (all 21 buildable cases).
# Usage: Rscript probe.R <this-folder> [png-out-dir]
args <- commandArgs(trailingOnly = TRUE)
source(file.path(args[1], "setup.R"))
outdir <- if (length(args) > 1) args[2] else file.path(tempdir(), "probe-png")
dir.create(outdir, showWarnings = FALSE)

split_vp <- function(vp) strsplit(vp, "::", fixed = TRUE)[[1]]
spans <- function(cell) {
  n <- as.integer(strsplit(sub(".*\\.", "", cell), "-", fixed = TRUE)[[1]])
  list(t = n[1], b = n[3], c1 = min(n[2], n[4]), c2 = max(n[2], n[4]))
}
rect_of <- function(parts) {          # parts: viewport names below ROOT
  upViewport(0)
  downViewport(do.call(vpPath, as.list(parts)), strict = TRUE)
  a <- deviceLoc(unit(0, "npc"), unit(0, "npc"))
  b <- deviceLoc(unit(1, "npc"), unit(1, "npc"))
  upViewport(0)
  px <- function(u) as.numeric(convertUnit(u, "inches")) * 96
  c(x0 = px(a$x), y0 = 640 - px(b$y), x1 = px(b$x), y1 = 640 - px(a$y))
}
label_of <- function(row) {
  g <- grid.get(do.call(gPath, as.list(c(split_vp(row$gp), row$name))))
  paste(g$label, collapse = " ")
}

probe <- function(id, p) {
  draw(p, file.path(outdir, paste0(id, ".png")))
  ls <- grid.ls(viewports = TRUE, grobs = TRUE, print = FALSE, fullNames = FALSE)
  d <- data.frame(type = ls$type, name = ls$name, vp = ls$vpPath, gp = ls$gPath, stringsAsFactors = FALSE)
  d <- d[!duplicated(d), ]
  grobs <- d[d$type %in% c("grobListing", "gTreeListing"), ]
  vps <- d[d$type == "vpListing", ]
  texts <- grobs[grepl("^GRID\\.text", grobs$name), ]

  # Panels: viewports that draw a panel.background rect. The cell is the component above the panel vp.
  bg <- grobs[grepl("^panel\\.background\\.\\.rect", grobs$name), ]
  panels <- lapply(seq_len(nrow(bg)), function(i) {
    parts <- split_vp(bg$vp[i])[-1]
    cellIdx <- length(parts) - 1
    list(vp = bg$vp[i], parent = paste(c("ROOT", parts[seq_len(cellIdx - 1)]), collapse = "::"),
         cell = parts[cellIdx], rect = rect_of(parts))
  })
  # Reading order: row bands by centre (5% of 640 px), then x.
  cy <- sapply(panels, function(p) (p$rect["y0"] + p$rect["y1"]) / 2)
  cx <- sapply(panels, function(p) (p$rect["x0"] + p$rect["x1"]) / 2)
  o <- order(cy); band <- integer(length(o)); start <- -Inf; b <- 0
  for (i in o) { if (cy[i] - start > 32) { b <- b + 1; start <- cy[i] }; band[i] <- b }
  panels <- panels[order(band, cx)]

  cell_text <- function(parent, cell) {
    under <- texts[startsWith(texts$vp, paste0(parent, "::", cell)), ]
    if (nrow(under) == 0) return("")
    labs <- vapply(seq_len(nrow(under)), function(i) label_of(under[i, ]), "")
    paste(labs[nzchar(labs)], collapse = "|")
  }
  associate <- function(pn, kind) {      # kind: axis-b, xlab-b, axis-l, ylab-l
    s <- spans(pn$cell)
    cand <- vps[vps$vp == pn$parent & startsWith(vps$name, kind), ]
    cand <- cand[!duplicated(cand$name), ]
    if (nrow(cand) == 0) return(NULL)
    sp <- lapply(cand$name, spans)
    sibs <- Filter(function(q) q$parent == pn$parent && q$cell != pn$cell, panels)
    ss <- lapply(sibs, function(q) spans(q$cell))
    if (kind %in% c("axis-b", "xlab-b")) {
      # Bound: the top row of the next panel below whose columns overlap this panel's.
      below <- vapply(ss, function(q) if (q$t > s$b && q$c1 <= s$c2 && q$c2 >= s$c1) q$t else Inf, 0)
      limit <- min(c(Inf, below))
      ok <- vapply(sp, function(q) q$c1 <= s$c1 && q$c2 >= s$c2 && q$t > s$b && q$t < limit, TRUE)
      if (!any(ok)) return(NULL)
      cand$name[ok][which.min(vapply(sp[ok], `[[`, 0L, "t"))]
    } else {
      # Bound: the right column of the next panel to the left whose rows overlap this panel's.
      left <- vapply(ss, function(q) if (q$c2 < s$c1 && q$t <= s$b && q$b >= s$t) q$c2 else -Inf, 0)
      limit <- max(c(-Inf, left))
      ok <- vapply(sp, function(q) q$t <= s$t && q$b >= s$b && q$c2 < s$c1 && q$c1 > limit, TRUE)
      if (!any(ok)) return(NULL)
      cand$name[ok][which.max(vapply(sp[ok], `[[`, 0L, "c2"))]
    }
  }
  obs <- list()
  for (k in seq_along(panels)) {
    pn <- panels[[k]]
    gridRows <- grobs[grobs$vp == pn$vp & grepl("^panel\\.grid\\.major", grobs$name), ]
    obs[[paste0("p", k, ".grid")]] <- if (any(grepl("polyline", gridRows$name))) "on" else "off"
    for (side in list(c("x", "axis-b", "xlab-b"), c("y", "axis-l", "ylab-l"))) {
      ax <- associate(pn, side[2])
      ticks <- FALSE
      if (!is.null(ax)) {
        r <- rect_of(c(split_vp(pn$parent)[-1], ax))
        size <- if (side[1] == "x") r["y1"] - r["y0"] else r["x1"] - r["x0"]
        ticks <- size >= 1 && nzchar(cell_text(pn$parent, ax))
      }
      obs[[paste0("p", k, ".", side[1], "Ticks")]] <- ticks
      lab <- associate(pn, side[3])
      obs[[paste0("p", k, ".", side[1], "Title")]] <- if (is.null(lab)) "" else cell_text(pn$parent, lab)
    }
  }
  # Colour bars: `bar` cells inside guide boxes. Legend containers: guide-box cells holding a guide table.
  inBox <- grepl("::guide-box", vps$vp)
  obs[["guides.colorbars"]] <- sum(inBox & grepl("^bar\\.", vps$name))
  tables <- vps[inBox & grepl("^guides\\.[0-9]", vps$name), ]
  boxOf <- vapply(tables$vp, function(v) { p <- split_vp(v); paste(p[seq_len(max(grep("^guide-box", p)))], collapse = "::") }, "")
  legends <- length(unique(boxOf))
  # Plot titles: title cells' text, in reading order of the cell.
  # Plot-title cells are `title` or `title-<i>` cells of a plot table, never inside a guide box.
  tcells <- vps[grepl("^title(-[0-9]+)?\\.[0-9]", vps$name) & !grepl("guide-box|::title", vps$vp), ]
  tcells <- tcells[!duplicated(paste(tcells$vp, tcells$name)), ]
  titles <- data.frame(text = character(), x = numeric(), y = numeric())
  for (i in seq_len(nrow(tcells))) {
    txt <- cell_text(tcells$vp[i], tcells$name[i])
    if (nzchar(txt)) {
      r <- rect_of(c(split_vp(tcells$vp[i])[-1], tcells$name[i]))
      titles[nrow(titles) + 1, ] <- list(txt, (r["x0"] + r["x1"]) / 2, (r["y0"] + r["y1"]) / 2)
    }
  }
  tb <- cumsum(c(1, diff(sort(titles$y)) > 32))[rank(titles$y, ties.method = "first")]
  titles <- titles[order(tb, titles$x), ]
  invisible(dev.off())
  list(id = id, panels = t(sapply(panels, `[[`, "rect")), cells = sapply(panels, `[[`, "cell"),
       titles = titles$text, legends = legends, obs = obs)
}

cases <- list(
  `standard-addition` = p1 + p2 + p3,
  `adding-to-patchwork` = (p1 + p2) + p3,
  `add-patchwork-to-plot` = p1 + (p2 + p3),
  `add-ggplot-elements` = p1 + p2 + theme_bw(),
  `nest-left` = (p1 + p2) - p3,
  `nest-right` = p1 - (p2 + p3),
  `stack-3` = p1 / p2 / p3,
  `pack-4` = p1 | p2 | p3 | p4,
  complex = pw,
  `add-to-all` = pw & theme_bw(),
  `add-to-level` = pw * theme_bw(),
  `multi-cell-collect` = wrap_plots(rep(list(p1), 8)) + plot_layout(design = "12345\n62378", axes = "collect", axis_titles = "collect"),
  `long-axis-labels` = p5l + p5l + p5l + p6 + plot_layout(2, 2, axes = "collect", axis_titles = "collect"),
  `empty-areas-collect` = wrap_plots(rep(list(p1), 6)) + plot_layout(axes = "collect", axis_titles = "collect", design = "#AB\nC#D\nEF#"),
  `collect-normal` = wrap_plots(p1 + p3_bar, guides = "collect"),
  `collect-null-unit` = wrap_plots(p1 + p_guides, guides = "collect"),
  `collect-multiple-null` = wrap_plots(p1 + p_guides + p_guides + labs(color = "another"), guides = "collect"),
  ncol = p1 + p2 + p3 + p4 + plot_layout(ncol = 3),
  nrow = p1 + p2 + p3 + p4 + plot_layout(nrow = 3),
  widths = p1 + p2 + p3 + p4 + plot_layout(widths = c(1, 2)),
  heights = p1 + p2 + p3 + p4 + plot_layout(heights = c(1, 2))
)
res <- list()
for (id in names(cases)) {
  t0 <- Sys.time()
  r <- tryCatch(probe(id, cases[[id]]), error = function(e) { invisible(try(dev.off(), silent = TRUE)); list(id = id, error = conditionMessage(e)) })
  res[[id]] <- r
  if (!is.null(r$error)) { cat(sprintf("%-22s ERROR %s\n", id, r$error)); next }
  g <- unlist(r$obs[grepl("\\.grid$", names(r$obs))])
  xt <- unlist(r$obs[grepl("xTicks$", names(r$obs))]); yt <- unlist(r$obs[grepl("yTicks$", names(r$obs))])
  cat(sprintf("%-22s panels %d  titles [%s]  legends %d  bars %d  grid %s  xTicks %s  yTicks %s  (%.1fs)\n",
    id, nrow(r$panels), paste(r$titles, collapse = ", "), r$legends, r$obs[["guides.colorbars"]],
    paste(g, collapse = ""), paste(as.integer(xt), collapse = ""), paste(as.integer(yt), collapse = ""),
    as.numeric(Sys.time() - t0, units = "secs")))
}
for (id in c("multi-cell-collect", "long-axis-labels", "empty-areas-collect")) {
  r <- res[[id]]
  cat("\n", id, "\n")
  for (k in seq_len(nrow(r$panels))) {
    o <- function(key) r$obs[[paste0("p", k, ".", key)]]
    cat(sprintf("  p%d %-22s x %.0f-%.0f y %.0f-%.0f  xTicks %-5s yTicks %-5s xTitle '%s' yTitle '%s'\n", k, r$cells[k],
      r$panels[k, "x0"], r$panels[k, "x1"], r$panels[k, "y0"], r$panels[k, "y1"], o("xTicks"), o("yTicks"), o("xTitle"), o("yTitle")))
  }
}
