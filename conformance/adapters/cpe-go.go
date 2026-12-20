// Command ebb-cpe-conformance replays Ebb's CPE input vectors with the Go reader.
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strings"

	ebb "github.com/velella-sh/ebb-go"
)

var (
	field     = regexp.MustCompile(`(?:\\.|[^:\\])+`)
	attribute = regexp.MustCompile(`(?i)^(?:\*|-|(?:\*|\?+)?(?:[a-z0-9._-]|\\[!"#$%&'()*+,/:;<=>?@\[\]\\^\x60{|}~])+(?:\*|\?+)?)$`)
	part      = regexp.MustCompile(`(?i)^[aho*-]$`)
	language  = regexp.MustCompile(`(?i)^(?:\*|-|[a-z]{2,3}(?:-(?:[a-z]{2}|[0-9]{3}))?)$`)
	quoted    = regexp.MustCompile(`\\(.)`)
	printable = regexp.MustCompile(`^[!-~]+$`)
)

type alias struct {
	CPE  string `json:"cpe"`
	PURL string `json:"purl"`
}

type request struct {
	CPE   string            `json:"cpe"`
	Rules []json.RawMessage `json:"rules"`
}

type answer struct {
	PURL    string    `json:"purl,omitempty"`
	Version string    `json:"version,omitempty"`
	Matches *[]string `json:"matchedRuleIds,omitempty"`
}

func fields(cpe string) []string {
	if len(cpe) < 8 || strings.ToLower(cpe[:8]) != "cpe:2.3:" || !printable.MatchString(cpe[8:]) {
		return nil
	}
	attributes := field.FindAllString(cpe[8:], -1)
	if len(attributes) != 11 || strings.Join(attributes, ":") != cpe[8:] || !part.MatchString(attributes[0]) {
		return nil
	}
	for index, value := range attributes {
		pattern := attribute
		if index == 6 {
			pattern = language
		}
		if !pattern.MatchString(value) {
			return nil
		}
	}
	return attributes
}

func resolve(cpe string, aliases map[string]alias) answer {
	attributes := fields(cpe)
	if attributes == nil {
		return answer{}
	}
	var response answer
	key := strings.ToLower(strings.Join(attributes[:3], ":"))
	if entry, found := aliases[key]; found && entry.PURL != "" {
		general := true
		for _, value := range attributes[4:] {
			general = general && (value == "*" || value == "-")
		}
		scope := strings.Join(attributes[4:], ":")
		if general || strings.EqualFold(scope, entry.CPE) {
			response.PURL = entry.PURL
		}
	}
	version := attributes[3]
	if version != "-" && !strings.ContainsAny(quoted.ReplaceAllString(version, ""), "*?") {
		response.Version = quoted.ReplaceAllString(version, "${1}")
	}
	return response
}

func run(path string) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var manifest struct{ Aliases []alias }
	if err := json.Unmarshal(data, &manifest); err != nil {
		return err
	}
	aliases := make(map[string]alias, len(manifest.Aliases))
	for _, entry := range manifest.Aliases {
		attributes := fields(entry.CPE)
		if attributes == nil {
			return fmt.Errorf("invalid registry CPE %q", entry.CPE)
		}
		key := strings.ToLower(strings.Join(attributes[:3], ":"))
		if _, duplicate := aliases[key]; duplicate {
			aliases[key] = alias{}
		} else {
			aliases[key] = alias{CPE: strings.Join(attributes[4:], ":"), PURL: entry.PURL}
		}
	}
	scanner := bufio.NewScanner(os.Stdin)
	encoder := json.NewEncoder(os.Stdout)
	for scanner.Scan() {
		var input request
		if err := json.Unmarshal(scanner.Bytes(), &input); err != nil {
			return err
		}
		response := resolve(input.CPE, aliases)
		if input.Rules != nil {
			matches := []string{}
			if response.PURL != "" && response.Version != "" {
				registry := &ebb.Registry{SchemaVersion: "ebb.registry.v2", Ecosystem: "conformance", Rules: input.Rules}
				result, err := ebb.Check(response.PURL, response.Version, ebb.WithRegistry(registry))
				if err != nil {
					return err
				}
				for _, match := range result.Matches {
					matches = append(matches, match.ID)
				}
			}
			response.Matches = &matches
		}
		if err := encoder.Encode(response); err != nil {
			return err
		}
	}
	return scanner.Err()
}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: ebb-cpe-conformance <alias manifest>")
		os.Exit(2)
	}
	if err := run(os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
