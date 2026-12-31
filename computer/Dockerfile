# Buddy's own computer: a small Linux desktop, separate from yours.
ARG BASE=debian:bookworm-slim
FROM ${BASE}
ARG BROWSER=firefox-esr
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      tigervnc-standalone-server tigervnc-tools openbox tint2 xterm xdotool maim x11-xserver-utils xsel dbus-x11 \
      pcmanfm mousepad python3 ca-certificates fonts-dejavu-core fonts-liberation adwaita-icon-theme procps ${BROWSER} \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 1000 buddy
# Office files and PDF. Kept apart, so a change here does not install everything again.
RUN apt-get update && apt-get install -y --no-install-recommends weasyprint poppler-utils \
      libreoffice-writer libreoffice-calc libreoffice-impress libreoffice-gtk3 python3-openpyxl fonts-crosextra-carlito fonts-crosextra-caladea \
  && rm -rf /var/lib/apt/lists/*
COPY policies.json /etc/firefox/policies/policies.json
# Keeps Firefox's own protections on while he drives it.
COPY browser.js /etc/firefox-esr/buddy.js
COPY control.py browse.py start.sh openbox.xml menu.xml taskbar.tint2rc browser browser.desktop office.xcu /opt/buddy/
RUN chmod 755 /opt/buddy/start.sh /opt/buddy/browser && mkdir -p /home/buddy/Shared && chown buddy:buddy /home/buddy/Shared
USER buddy
WORKDIR /home/buddy
EXPOSE 5900 7000
CMD ["/opt/buddy/start.sh"]
