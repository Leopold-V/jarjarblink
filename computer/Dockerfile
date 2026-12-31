# Buddy's own computer: a small Linux desktop, separate from yours.
ARG BASE=debian:bookworm-slim
FROM ${BASE}
ARG BROWSER=firefox-esr
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      tigervnc-standalone-server tigervnc-tools openbox tint2 xterm xdotool maim x11-xserver-utils xsel dbus-x11 \
      pcmanfm mousepad gnumeric python3 ca-certificates fonts-dejavu-core fonts-liberation adwaita-icon-theme procps ${BROWSER} \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --uid 1000 buddy
# Reads and makes PDF files. Kept apart, so adding it does not install everything again.
RUN apt-get update && apt-get install -y --no-install-recommends weasyprint poppler-utils && rm -rf /var/lib/apt/lists/*
COPY policies.json /etc/firefox/policies/policies.json
COPY control.py start.sh openbox.xml /opt/buddy/
RUN chmod 755 /opt/buddy/start.sh && mkdir -p /home/buddy/Shared && chown buddy:buddy /home/buddy/Shared
USER buddy
WORKDIR /home/buddy
EXPOSE 5900 7000
CMD ["/opt/buddy/start.sh"]
