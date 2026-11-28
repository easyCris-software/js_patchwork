# Measures R patchwork's layout of each benchmark case (spec §11, plan Task 21), using the reading rules
# proven by docs/superpowers/plans/2026-11-23-js-patchwork-v0.2-r-probe/probe.R.
# Usage: Rscript bench/r/parity.R <out-dir>
# Reads <out-dir>/cases.json ([{ id, r, measure }]); writes <out-dir>/r/<id>.png for every case and
# <out-dir>/r-parity.json with { panels, titles, legends, observations } (or { error }) for each measured case.
script <- sub("^--file=", "", grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)[1])
source(file.path(dirname(script), "common.R"))
out <- commandArgs(trailingOnly = TRUE)[1]
pngs <- file.path(out, "r")
dir.create(pngs, showWarnings = FALSE, recursive = TRUE)

split_vp <- function(vp) strsplit(vp, "::", fixed = TRUE)[[1]]
# A gtable cell viewport is named <cell>.<t>-<r>-<b>-<l>.
spans <- function(cell) {
  n <- as.integer(strsplit(sub(".*\\.", "", cell), "-", fixed = TRUE)[[1]])
  list(t = n[1], b = n[3], c1 = min(n[2], n[4]), c2 = max(n[2], n[4]))
}
# A viewport's rectangle in device pixels (96 per inch), y down.
rect_of <- function(parts) {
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

measure <- function(png, p, owners = FALSE) {
  draw(p, png)
  on.exit(invisible(dev.off()))
  ls <- grid.ls(viewports = TRUE, grobs = TRUE, print = FALSE, fullNames = FALSE)
  d <- data.frame(type = ls$type, name = ls$name, vp = ls$vpPath, gp = ls$gPath, stringsAsFactors = FALSE)
  d <- d[!duplicated(d), ]
  grobs <- d[d$type %in% c("grobListing", "gTreeListing"), ]
  vps <- d[d$type == "vpListing", ]
  texts <- grobs[grepl("^GRID\\.text", grobs$name), ]

  # Panels: viewports that draw a panel.background rect. The cell is the viewport directly above.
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
  # A panel's axis-b / xlab-b: cells in its table spanning its columns, starting below it and above the
  # next panel below whose columns overlap; axis-l / ylab-l likewise to the left.
  associate <- function(pn, kind) {
    s <- spans(pn$cell)
    cand <- vps[vps$vp == pn$parent & startsWith(vps$name, kind), ]
    cand <- cand[!duplicated(cand$name), ]
    if (nrow(cand) == 0) return(NULL)
    sp <- lapply(cand$name, spans)
    sibs <- Filter(function(q) q$parent == pn$parent && q$cell != pn$cell, panels)
    ss <- lapply(sibs, function(q) spans(q$cell))
    if (kind %in% c("axis-b", "xlab-b")) {
      below <- vapply(ss, function(q) if (q$t > s$b && q$c1 <= s$c2 && q$c2 >= s$c1) q$t else Inf, 0)
      limit <- min(c(Inf, below))
      ok <- vapply(sp, function(q) q$c1 <= s$c1 && q$c2 >= s$c2 && q$t > s$b && q$t < limit, TRUE)
      if (!any(ok)) return(NULL)
      cand$name[ok][which.min(vapply(sp[ok], `[[`, 0L, "t"))]
    } else {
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
      tick_text <- ""
      if (!is.null(ax)) {
        r <- rect_of(c(split_vp(pn$parent)[-1], ax))
        size <- if (side[1] == "x") r["y1"] - r["y0"] else r["x1"] - r["x0"]
        tick_text <- cell_text(pn$parent, ax)
        ticks <- unname(size >= 1) && nzchar(tick_text)
      }
      obs[[paste0("p", k, ".", side[1], "Ticks")]] <- ticks
      if (side[1] == "y") obs[[paste0("p", k, ".longYTicks")]] <- ticks && grepl("a long axis label signifying", tick_text, fixed = TRUE)
      lab <- associate(pn, side[3])
      obs[[paste0("p", k, ".", side[1], "Title")]] <- if (is.null(lab)) "" else cell_text(pn$parent, lab)
    }
  }
  # Axis titles drawn in all, by letter: xlab and ylab cells with text, each counted once however many plots it spans
  # (maintainer review: a stretched title is one title, not one per plot).
  title_count <- function(pattern) {
    cells <- vps[grepl(pattern, vps$name), ]
    cells <- cells[!duplicated(paste(cells$vp, cells$name)), ]
    if (nrow(cells) == 0) return(0L)
    sum(vapply(seq_len(nrow(cells)), function(i) nzchar(cell_text(cells$vp[i], cells$name[i])), TRUE))
  }
  obs[["axisTitles.x"]] <- title_count("^xlab-[bt]")
  obs[["axisTitles.y"]] <- title_count("^ylab-[lr]")
  # Colour bars: `bar` cells inside guide boxes. Legend containers: guide-box cells holding a guide table.
  inBox <- grepl("::guide-box", vps$vp)
  obs[["guides.colorbars"]] <- sum(inBox & grepl("^bar\\.", vps$name))
  tables <- vps[inBox & grepl("^guides\\.[0-9]", vps$name), ]
  boxOf <- vapply(tables$vp, function(v) { p <- split_vp(v); paste(p[seq_len(max(grep("^guide-box", p)))], collapse = "::") }, "")
  # Guide owners (layout picker, Task 14): each guide box's plot, by the occurrence number on the component directly
  # under ROOT::layout: free_panel-N for a freed plot, guide-box-<side>-N for a plot's own box; panel-N or free_panel-N
  # names that plot's panel. A numberless guide-box-<side> at that level is a collected box ("scope"). Unmatched fails.
  if (owners) {
    occurrence <- function(component, pattern) {
      m <- regmatches(component, regexec(pattern, component))[[1]]
      if (length(m) == 0) NA_integer_ else as.integer(m[length(m)])
    }
    panelOcc <- vapply(panels, function(pn) occurrence(split_vp(pn$vp)[3], "^(free_)?panel-([0-9]+)\\."), 0L)
    ownerOf <- function(box) {
      top <- split_vp(box)[3]
      n <- occurrence(top, "^(free_panel|guide-box-[a-z]+)-([0-9]+)\\.")
      if (is.na(n)) {
        if (grepl("^guide-box-[a-z]+\\.", top)) return("scope")
        stop(sprintf("guide box %s has no owner", box))
      }
      k <- which(panelOcc == n)
      if (length(k) != 1) stop(sprintf("guide box %s matches %d panels", box, length(k)))
      as.character(k)
    }
    owned <- vapply(unique(boxOf), ownerOf, "")
    obs[["guides.owners"]] <- paste(owned[order(suppressWarnings(as.numeric(owned)), owned)], collapse = ",")
  }
  # Plot titles: `title` or `title-<i>` cells of a plot table, never inside a guide box or an inner title table.
  tcells <- vps[grepl("^title(-[0-9]+)?\\.[0-9]", vps$name) & !grepl("guide-box|::title", vps$vp), ]
  tcells <- tcells[!duplicated(paste(tcells$vp, tcells$name)), ]
  titles <- list()
  for (i in seq_len(nrow(tcells))) {
    txt <- cell_text(tcells$vp[i], tcells$name[i])
    if (nzchar(txt)) {
      r <- rect_of(c(split_vp(tcells$vp[i])[-1], tcells$name[i]))
      titles[[length(titles) + 1]] <- list(text = txt, x = unname((r["x0"] + r["x1"]) / 2), y = unname((r["y0"] + r["y1"]) / 2))
    }
  }
  list(
    panels = lapply(panels, function(p) as.list(p$rect)),
    titles = titles,
    legends = length(unique(boxOf)),
    observations = obs
  )
}

cases <- jsonlite::read_json(file.path(out, "cases.json"))
result <- list()
upstream <- list(p3 = p3_bar, pw = test_composition(p3_bar))
for (case in cases) {
  png <- file.path(pngs, paste0(case$id, ".png"))
  t0 <- Sys.time()
  entry <- tryCatch({
    expression <- parse(text = case$r)
    p <- eval(expression)
    if (isTRUE(case$measure)) measure(png, p, isTRUE(case$owners)) else { draw(p, png); invisible(dev.off()); list(drawn = TRUE) }
  }, error = function(e) { invisible(try(dev.off(), silent = TRUE)); list(error = conditionMessage(e)) })
  if (!is.null(entry$error)) stop(sprintf("R reference %s: %s", case$id, entry$error))
  if (isTRUE(case$measure) && any(all.vars(expression) %in% names(upstream))) {
    entry$upstreamGuide <- measure(file.path(pngs, paste0(case$id, "-upstream-guide.png")),
                                   eval(expression, envir = upstream, enclos = globalenv()))
  }
  if (case$id == "long-axis-labels") {
    # Keep the same axes and red interrupting plot; shorten only the long tick text.
    # Collection should allocate the extra width at the left edge, never in the gutter.
    short <- p1 + scale_y_continuous(labels = function(x) paste0("a ", x))
    control <- measure(file.path(pngs, "short-label-control.png"),
                       short + short + short + p6 + plot_layout(2, 2, axes = "collect", axis_titles = "collect"))
    entry$observations$shortLabelGutterPx <- control$panels[[2]]$x0 - control$panels[[1]]$x1
  }
  if (case$id == "picker-centre-legend") {
    # The unfreed control (layout picker, Task 14): without free(), C's legend widens B; the observer must see it.
    control <- measure(file.path(pngs, "picker-centre-control.png"), wrap_plots(p1, p1, p_l2, design = "AABB\n#CC#"))
    width <- function(r) r[["x1"]] - r[["x0"]]
    entry$observations$unfreedPeerGapPx <- width(control$panels[[2]]) - width(control$panels[[1]])
  }
  result[[case$id]] <- entry
  cat(sprintf("%-22s %s (%.1fs)\n", case$id, if (!is.null(entry$error)) paste("ERROR", entry$error) else if (isTRUE(case$measure)) "measured" else "drawn",
    as.numeric(Sys.time() - t0, units = "secs")))
}
jsonlite::write_json(result, file.path(out, "r-parity.json"), auto_unbox = TRUE, digits = NA, pretty = TRUE)
